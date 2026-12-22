import { quotePolicySurcharge, freezePolicySurcharge, policySurchargeIntentParams, policySurchargeReceipt, loadPolicySurchargeDisclosure } from "./surcharge";
import { dollarsToCents } from "@/lib/charges/money";
import { randomUUID } from "crypto";
import Stripe from "stripe";
import type { AppointmentChangeAction } from "@/lib/appointments/change-policy";
import { changeNoticeBand } from "@/lib/appointments/change-policy";
import type { ChargeLineItem } from "@/lib/charges/types";
import { buildChangeRecoveryPayload } from "@/lib/policy-fees/change-recovery";
import { executePolicyFee } from "@/lib/policy-fees/execute";
import { policyFeeFromRows, type PolicyPriceRow } from "@/lib/policy-fees/coverage";
import {
  acquirePolicyFeeChange,
  beginPolicyFeeClaim,
  completePolicyFeeClaim,
  failPolicyFeeClaim,
  loadActiveCoverage,
  loadAuthorizedCap,
  loadAuthorizedReopen,
  loadPolicyFeeClaim,
  markPolicyFeeChangeApplied,
  markPolicyFeePaymentUnknown,
  priceWithCap,
  recordPolicyFeePayment,
  reservePolicyFeeStripeSubmit,
  visitHasUnreviewedLegacyPolicyCharge,
} from "@/lib/policy-fees/db";
import {
  policyFeeStripeMetadata,
  searchStripePolicyPayment,
} from "@/lib/policy-fees/stripe-lookup";
import {
  policyFeeForfeitsService,
  policyFeeIdempotencyKey,
  type PolicyFeeAction,
} from "@/lib/policy-fees/keys";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrCreateStripeCustomerId } from "@/lib/payments/service";
import { isStripeConfigured } from "@/lib/stripe/config";
import { getStripe } from "@/lib/stripe/server";

export type SettleRow = PolicyPriceRow & {
  id: string;
  appointment_date: string;
  scheduled_start?: number | null;
  payment_method_id?: string | null;
  status?: string | null;
  appointment_time?: string | null;
  time_preference?: string | null;
  visit_sequence?: number | null;
};

export type CustomerPolicySettlement =
  | {
      ok: true;
      fee: number;
      claimId: string;
      performChange: boolean;
      cardBrand?: string;
      cardLast4?: string;
    }
  | {
      error:
        | "payment_required"
        | "misconfigured"
        | "server"
        | "payment_failed"
        | "price_review_required"
        | "coverage_review_required"
        | "fee_changed"
        | "visit_busy"
        | "conflict"
        | "payment_pending"
        | "payment_unknown";
    };

function feeLabel(action: AppointmentChangeAction) {
  if (action === "reschedule") return "Late reschedule fee";
  if (action === "remove_dog") return "Removed dog fee";
  return "Cancellation fee";
}

export function policyChangeOperationKey(input: {
  action: PolicyFeeAction;
  visitId: string;
  rows: SettleRow[];
  rescheduleTo?: { date: string; slotStartMinutes: number };
  reopenId?: string | null;
}) {
  const fromDate = [...input.rows].sort((a, b) =>
    a.appointment_date.localeCompare(b.appointment_date),
  )[0]?.appointment_date;
  const fromSlot = input.rows.reduce<number | null>((min, row) => {
    if (row.scheduled_start == null) return min;
    return min == null ? row.scheduled_start : Math.min(min, row.scheduled_start);
  }, null);
  return policyFeeIdempotencyKey({
    action: input.action,
    visitId: input.visitId,
    appointmentId: input.rows[0]?.id,
    fromDate,
    fromSlot,
    toDate: input.rescheduleTo?.date,
    toSlot: input.rescheduleTo?.slotStartMinutes,
    reopenId: input.reopenId,
  });
}

export async function previewCustomerPolicyFee(input: {
  action: AppointmentChangeAction;
  rows: SettleRow[];
  visitId: string | null;
  rescheduleTo?: { date: string; slotStartMinutes: number };
  customerId?: string;
}) {
  if (input.action === "add_dog") {
    return { fee: 0, needsPriceReview: false, collectCap: null as number | null, waiver: 0 };
  }
  if (!input.visitId) {
    return { fee: 0, needsPriceReview: true, collectCap: null, waiver: 0 };
  }
  if (await visitHasUnreviewedLegacyPolicyCharge(input.visitId)) {
    return { fee: 0, needsPriceReview: true, collectCap: null, waiver: 0 };
  }
  const first = input.rows[0];
  const band = first
    ? changeNoticeBand(first.appointment_date, first.scheduled_start ?? null)
    : "complimentary";
  const priced = policyFeeFromRows({
    action: input.action,
    rows: input.rows,
    coverage: await loadActiveCoverage(input.visitId),
    band,
  });
  if (!priced.ok) {
    return { fee: 0, needsPriceReview: true, collectCap: null, waiver: 0 };
  }
  const key = policyChangeOperationKey({
    action: input.action,
    visitId: input.visitId,
    rows: input.rows,
    rescheduleTo: input.rescheduleTo,
  });
  const existing = await loadOpenPolicyChangeClaim(key);
  if (existing) {
    const frozen = await loadPolicySurchargeDisclosure(existing.stripeIdempotencyKey);
    return { fee: existing.chargedAmount, needsPriceReview: false, collectCap: null, waiver: 0, surchargeCents: frozen?.surcharge_cents ?? 0, surchargeRateBasisPoints: 0 };
  }
  const cap = await loadAuthorizedCap(key);
  const net = priceWithCap(priced.computed, cap);
  if (!net.ok) {
    return { fee: 0, needsPriceReview: true, collectCap: null, waiver: 0 };
  }
  const method = input.customerId && net.charged > 0 ? await resolvePolicyPaymentMethod(input.customerId, first?.payment_method_id ?? null) : null;
  const surcharge = input.customerId && method ? await quotePolicySurcharge({ customerId: input.customerId, paymentMethodId: method.id, principalCents: dollarsToCents(net.charged) }) : null;
  return {
    fee: net.charged,
    surchargeCents: surcharge?.surchargeCents ?? 0,
    surchargeRateBasisPoints: surcharge?.rateBasisPoints ?? 0,
    needsPriceReview: false,
    collectCap: net.collectCap,
    waiver: net.waiver,
  };
}

export async function resolvePolicyPaymentMethod(customerId: string, appointmentMethodId: string | null) {
  const admin = createAdminClient();
  const query = admin
    .from("payment_methods")
    .select("id, stripe_payment_method_id, brand, last4")
    .eq("customer_id", customerId);
  let { data } = appointmentMethodId
    ? await query.eq("id", appointmentMethodId).maybeSingle()
    : await query.order("is_default", { ascending: false }).limit(1).maybeSingle();
  if (!data && appointmentMethodId) {
    ({ data } = await admin
      .from("payment_methods")
      .select("id, stripe_payment_method_id, brand, last4")
      .eq("customer_id", customerId)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle());
  }
  if (data?.id && data.stripe_payment_method_id) {
    return {
      id: data.id as string,
      stripePaymentMethodId: data.stripe_payment_method_id as string,
      brand: (data.brand as string | null) ?? undefined,
      last4: (data.last4 as string | null) ?? undefined,
    };
  }
  return null;
}

export async function settleCustomerPolicyFee(input: {
  action: AppointmentChangeAction;
  rows: SettleRow[];
  visitId: string | null | undefined;
  customerId: string;
  customerEmail?: string;
  expectedAmount?: number | null;
  expectedSurchargeCents?: number;
  surchargeNoticeConfirmed?: boolean;
  staff?: { actorId: string; collectCap: number; expectedPolicyFee: number };
  rescheduleTo?: { date: string; slotStartMinutes: number };
}): Promise<CustomerPolicySettlement> {
  if (input.action === "add_dog") return { error: "conflict" };
  if (!input.visitId) return { error: "coverage_review_required" };
  if (input.rows.length === 0) return { error: "conflict" };
  if (await visitHasUnreviewedLegacyPolicyCharge(input.visitId)) {
    return { error: "coverage_review_required" };
  }
  const first = input.rows[0];
  const band = changeNoticeBand(first.appointment_date, first.scheduled_start ?? null);
  const coverage = await loadActiveCoverage(input.visitId);
  const priced = policyFeeFromRows({
    action: input.action,
    rows: input.rows,
    coverage,
    band,
  });
  if (!priced.ok) return { error: "price_review_required" };

  let key = policyChangeOperationKey({
    action: input.action,
    visitId: input.visitId,
    rows: input.rows,
    rescheduleTo: input.rescheduleTo,
  });
  const reopen = await loadAuthorizedReopen(input.visitId, input.action);
  if (reopen && key !== reopen.idempotencyKey) {
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("policy_fee_claims")
      .select("status, appointment_change_applied")
      .eq("idempotency_key", key)
      .maybeSingle();
    if (
      existing &&
      existing.status !== "failed" &&
      existing.appointment_change_applied
    ) {
      key = reopen.idempotencyKey;
    }
  }

  const cap = await loadAuthorizedCap(key);
  const policy = priceWithCap(priced.computed, cap);
  if (!policy.ok) return { error: "server" };
  const staffCap = input.staff?.collectCap;
  const net = priceWithCap(priced.computed, staffCap ?? cap);
  if (!net.ok) return { error: "server" };
  if (typeof input.expectedAmount !== "number" || !Number.isFinite(input.expectedAmount)) {
    return { error: "fee_changed" };
  }
  const existing = await loadOpenPolicyChangeClaim(key);
  if (input.expectedAmount !== (existing?.chargedAmount ?? net.charged)) {
    return { error: "fee_changed" };
  }
  if (input.staff && (policy.charged !== input.staff.expectedPolicyFee ||
    input.staff.collectCap > policy.charged)) {
    if (!existing || existing.chargedAmount !== input.staff.collectCap) {
      return { error: "fee_changed" };
    }
  }

  const requiresSavedMethod = !existing &&
    (net.charged > 0 || (input.action === "cancel" && !input.staff));
  let method = requiresSavedMethod
    ? await resolvePolicyPaymentMethod(input.customerId, first.payment_method_id ?? null)
    : null;
  if (requiresSavedMethod && !method) return { error: "payment_required" };
  let stripeCustomerId: string | null = null;
  if (net.charged > 0 && !existing) {
    if (!getStripe() || !isStripeConfigured()) return { error: "misconfigured" };
    stripeCustomerId = await getOrCreateStripeCustomerId(
      input.customerId,
      input.customerEmail,
    );
    if (!stripeCustomerId) return { error: "server" };
  }

  const needsQuote = net.charged > 0 && (!existing || (existing.paymentState === "none" && !existing.stripeSubmittedAt && !existing.stripePaymentIntentId));
  if (needsQuote && !method) method = await resolvePolicyPaymentMethod(input.customerId, first.payment_method_id ?? null);
  let surchargeQuote = { surchargeCents: 0, rateBasisPoints: 0 } as Awaited<ReturnType<typeof quotePolicySurcharge>>;
  if (needsQuote && method) {
    try {
      surchargeQuote = await quotePolicySurcharge({ customerId: input.customerId, paymentMethodId: method.id, principalCents: dollarsToCents(existing?.chargedAmount ?? net.charged) });
    } catch { return { error: "server" }; }
    if (surchargeQuote.surchargeCents !== (input.expectedSurchargeCents ?? 0) ||
        (surchargeQuote.surchargeCents > 0 && input.staff && input.surchargeNoticeConfirmed !== true)) return { error: "fee_changed" };
  }

  let begun;
  try {
    begun = await beginPolicyFeeClaim({
      idempotencyKey: key,
      visitId: input.visitId,
      action: input.action,
      appointmentId: first.id,
      affectedAppointmentIds: priced.affectedAppointmentIds,
      includesTravel: priced.includesTravel,
      forfeit: policyFeeForfeitsService(input.action),
      computed: net.computed,
      charged: net.charged,
      waiver: net.waiver,
      tender: net.charged > 0 ? "card" : null,
      actorId: input.staff?.actorId ?? input.customerId,
      changePayload: buildChangeRecoveryPayload({
        operationId: key,
        action: input.action,
        visitId: input.visitId,
        confirmedFee: net.charged,
        rows: input.rows,
        rescheduleTo: input.rescheduleTo ?? null,
      }),
      expectedAmount: input.expectedAmount,
      staffCollectCap: input.staff && !existing && staffCap !== policy.charged ? staffCap : undefined,
    });
  } catch (error) {
    console.error("beginPolicyFeeClaim failed:", error);
    return { error: "server" };
  }

  if (begun.outcome === "fee_changed" || begun.outcome === "amount_mismatch") {
    return { error: "fee_changed" };
  }
  if (begun.outcome === "visit_busy") return { error: "visit_busy" };
  if (begun.outcome === "coverage_conflict") return { error: "conflict" };
  if (begun.outcome !== "created" && begun.outcome !== "existing") {
    return { error: "server" };
  }

  let claim = begun.claim;
  try {
    claim = (await loadPolicyFeeClaim(begun.claim.id)) ?? begun.claim;
  } catch (error) {
    console.error("loadPolicyFeeClaim failed:", error);
    return { error: "server" };
  }
  if (claim.chargedAmount !== input.expectedAmount) return { error: "fee_changed" };
  if (claim.appointmentChangeApplied) {
    return { ok: true, fee: claim.chargedAmount, claimId: claim.id, performChange: false };
  }
  if (claim.status === "charged") {
    return { ok: true, fee: claim.chargedAmount, claimId: claim.id, performChange: true };
  }
  if (claim.status === "waived" || claim.status === "no_fee" || claim.chargedAmount <= 0) {
    return { ok: true, fee: claim.chargedAmount, claimId: claim.id, performChange: true };
  }

  const needsNewCardCharge =
    claim.paymentState === "none" &&
    !claim.stripeSubmittedAt &&
    !claim.stripePaymentIntentId;
  if (needsNewCardCharge && (!method || !stripeCustomerId)) {
    method =
      method ??
      (await resolvePolicyPaymentMethod(input.customerId, first.payment_method_id ?? null));
    if (!method) return { error: "payment_required" };
    stripeCustomerId =
      stripeCustomerId ??
      (await getOrCreateStripeCustomerId(input.customerId, input.customerEmail));
    if (!stripeCustomerId) return { error: "server" };
  }
  const savedMethod = method;
  const savedCustomerId = stripeCustomerId;
  if (needsNewCardCharge && (!savedMethod || !savedCustomerId)) return { error: "server" };
  const stripe = getStripe();
  if (!stripe || !isStripeConfigured()) return { error: "misconfigured" };

  if (needsNewCardCharge) {
    try {
      await freezePolicySurcharge({ quote: surchargeQuote, claimId: claim.id, key: claim.stripeIdempotencyKey,
        customerId: input.customerId, actorId: input.staff?.actorId ?? input.customerId,
        principalCents: dollarsToCents(claim.chargedAmount), expectedSurchargeCents: input.expectedSurchargeCents,
        disclosed: !input.staff || input.surchargeNoticeConfirmed === true, customerConfirmation: !input.staff });
    } catch { return { error: "fee_changed" }; }
  }
  const admin = createAdminClient();
  const execution = await executePolicyFee(
    {
      loadClaim: async () => (await loadPolicyFeeClaim(claim.id)) ?? claim,
      reserveStripeSubmit: reservePolicyFeeStripeSubmit,
      searchPaymentIntents: (payment) =>
        searchStripePolicyPayment(stripe, payment.claimId, payment.idempotencyKey),
      recordPayment: recordPolicyFeePayment,
      markUnknown: markPolicyFeePaymentUnknown,
      claimAppointmentChange: acquirePolicyFeeChange,
      createPaymentIntent: async (payment) => {
        if (!savedMethod || !savedCustomerId) {
          throw new Error("saved card is required for a new charge");
        }
        try {
          const surcharge = await policySurchargeIntentParams({ key: payment.idempotencyKey, claimId: claim.id,
            baseCents: payment.amountCents, stripePaymentMethodId: savedMethod.stripePaymentMethodId });
          const params = {
              amount: surcharge.amount,
              ...(surcharge.amount_details ? { amount_details: surcharge.amount_details } : {}),
              currency: "usd",
              customer: savedCustomerId,
              payment_method: savedMethod.stripePaymentMethodId,
              confirm: true,
              off_session: true,
              receipt_email: input.customerEmail?.trim() || undefined,
              description: `K9 Atelier ${input.action.replaceAll("_", " ")} fee`,
              metadata: policyFeeStripeMetadata({
                claimId: claim.id,
                idempotencyKey: payment.idempotencyKey,
                appointmentId: first.id,
                kind: "cancellation",
              }),
            };
          const intent = await stripe.paymentIntents.create(params as unknown as Stripe.PaymentIntentCreateParams,
            { idempotencyKey: payment.idempotencyKey, ...surcharge.options });
          return { id: intent.id, status: intent.status };
        } catch (error) {
          if (error instanceof Stripe.errors.StripeCardError && error.payment_intent) {
            return { id: error.payment_intent.id, status: error.payment_intent.status };
          }
          throw error;
        }
      },
      retrievePaymentIntent: async (id) => {
        const intent = await stripe.paymentIntents.retrieve(id);
        return { id: intent.id, status: intent.status };
      },
      recordCharge: async ({ claimId, paymentIntentId }) => {
        const line: ChargeLineItem = {
          id: randomUUID(),
          label: feeLabel(input.action),
          amount: claim.chargedAmount,
        };
        const receipt = await policySurchargeReceipt({ stripe, intentId: paymentIntentId, key: claim.stripeIdempotencyKey,
          claimId, principalCents: dollarsToCents(claim.chargedAmount) });
        const { data, error } = await admin
          .from("appointment_charges")
          .insert({
            appointment_id: first.id,
            visit_id: input.visitId,
            claim_id: claimId,
            kind: "cancellation",
            status: "paid",
            line_items: receipt.surcharge ? [line, receipt.surcharge] : [line],
            subtotal: receipt.total,
            tip_amount: 0,
            total: receipt.total,
            created_by: input.staff?.actorId ?? input.customerId,
            payment_method_id: savedMethod?.id ?? null,
            tender: "card",
            stripe_payment_intent_id: paymentIntentId,
            paid_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (error?.code === "23505") {
          const { data: existing } = await admin
            .from("appointment_charges")
            .select("id")
            .eq("claim_id", claimId)
            .maybeSingle();
          if (existing?.id) return { chargeId: existing.id as string };
        }
        if (error || !data) throw error ?? new Error("charge insert failed");
        return { chargeId: data.id as string };
      },
      completeClaim: completePolicyFeeClaim,
      failClaim: (claimId) => failPolicyFeeClaim(claimId, "card_declined"),
      applyAppointmentChange: async () => undefined,
      markChangeApplied: async () => false,
    },
    { settlePaymentOnly: true },
  ).catch((error: unknown) => {
    console.error("Policy fee settlement needs reconciliation:", claim.id, error instanceof Error ? error.name : "unknown");
    return null;
  });

  if (!execution) return { error: "payment_unknown" };
  if (execution.outcome === "declined") return { error: "payment_failed" };
  if (execution.outcome === "in_progress") return { error: "payment_pending" };
  if (execution.outcome === "needs_review") return { error: "payment_unknown" };
  return {
    ok: true,
    fee: claim.chargedAmount,
    claimId: claim.id,
    performChange: true,
    cardBrand: savedMethod?.brand,
    cardLast4: savedMethod?.last4,
  };
}

export async function loadOpenPolicyChangeClaim(key: string) {
  const { data, error } = await createAdminClient()
    .from("policy_fee_claims")
    .select("id")
    .eq("idempotency_key", key)
    .neq("status", "failed")
    .maybeSingle();
  if (error) throw error;
  return data ? await loadPolicyFeeClaim(data.id) : null;
}

export async function finishCustomerPolicyChange(claimId: string) {
  await markPolicyFeeChangeApplied(claimId);
}
