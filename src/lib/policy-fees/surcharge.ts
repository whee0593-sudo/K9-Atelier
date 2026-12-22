import "server-only";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { getOrCreateStripeCustomerId } from "@/lib/payments/service";
import { readActivePolicySurchargeRate } from "@/lib/charges/surcharge-settings";
import { POLICY_SURCHARGE_TERMS_VERSION } from "@/lib/charges/policy-surcharge-terms";
import { verifiedCardSurcharge, SURCHARGE_API_VERSION } from "@/lib/charges/stripe-surcharge";
import { feeId, feeLabel } from "@/lib/charges/credit-card-fee";
import type { ChargeLineItem } from "@/lib/charges/types";

export type PolicySurchargeQuote = { surchargeCents: number; rateBasisPoints: number; consentId?: string; stripePaymentMethodId?: string; paymentMethodId?: string };
const noFee: PolicySurchargeQuote = { surchargeCents: 0, rateBasisPoints: 0 };
export async function quotePolicySurcharge(input: { customerId: string; paymentMethodId?: string | null; principalCents: number }): Promise<PolicySurchargeQuote> {
  const rate = await readActivePolicySurchargeRate();
  if (!rate || !input.paymentMethodId || input.principalCents < 50) return noFee;
  const admin = createAdminClient();
  const { data: method, error: methodError } = await admin.from("payment_methods").select("id, stripe_payment_method_id, brand")
    .eq("customer_id", input.customerId).eq("id", input.paymentMethodId).maybeSingle();
  if (methodError) throw methodError;
  if (!method) return noFee;
  const stripe = getStripe();
  if (!stripe) throw new Error("Stripe unavailable.");
  const card = await stripe.paymentMethods.retrieve(method.stripe_payment_method_id);
  if (card.type !== "card" || card.card?.funding !== "credit") return noFee;
  const { data: consent, error } = await admin.from("policy_card_surcharge_consents")
    .select("id,max_basis_points").eq("customer_id", input.customerId).eq("payment_method_id", method.id)
    .eq("stripe_payment_method_id", method.stripe_payment_method_id).eq("card_brand", card.card.brand)
    .eq("policy_version", POLICY_SURCHARGE_TERMS_VERSION).is("revoked_at", null)
    .gte("max_basis_points", rate).order("accepted_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!consent) return noFee;
  const customerId = await getOrCreateStripeCustomerId(input.customerId, undefined);
  if (!customerId) throw new Error("Stripe customer unavailable.");
  const fee = await verifiedCardSurcharge({ stripe, customerId, paymentMethodId: method.stripe_payment_method_id,
    dueCents: input.principalCents, rate });
  return fee ? { surchargeCents: Math.round(fee.amount * 100), rateBasisPoints: rate, consentId: consent.id,
    paymentMethodId: method.id, stripePaymentMethodId: method.stripe_payment_method_id } : noFee;
}

type Disclosure = { stripe_idempotency_key: string; claim_id: string; customer_id: string; consent_id: string; payment_method_id: string;
  stripe_payment_method_id: string; principal_cents: number; surcharge_cents: number; actor_id: string; disclosure_channel: string };
export async function loadPolicySurchargeDisclosure(key: string): Promise<Disclosure | null> {
  const { data, error } = await createAdminClient().from("policy_fee_surcharge_disclosures").select("*")
    .eq("stripe_idempotency_key", key).maybeSingle();
  if (error) throw error;
  return data as Disclosure | null;
}

/** Called BEFORE Stripe reserves/submits the claim. Record only the exact amount
 * the customer saw or the staff member confirms was disclosed with alternatives. */
export async function freezePolicySurcharge(input: {
  quote: PolicySurchargeQuote; claimId: string; key: string; customerId: string; actorId: string;
  principalCents: number; expectedSurchargeCents?: number; disclosed: boolean; customerConfirmation: boolean;
}) {
  const { quote } = input;
  if (quote.surchargeCents !== (input.expectedSurchargeCents ?? 0)) throw new Error("Policy fee changed.");
  if (quote.surchargeCents <= 0) {
    if (await loadPolicySurchargeDisclosure(input.key)) throw new Error("Prior surcharge disclosure changed.");
    return;
  }
  if (!input.disclosed || !quote.consentId || !quote.paymentMethodId || !quote.stripePaymentMethodId) throw new Error("Surcharge disclosure required.");
  const record: Disclosure = {
    stripe_idempotency_key: input.key, claim_id: input.claimId, customer_id: input.customerId,
    consent_id: quote.consentId, payment_method_id: quote.paymentMethodId,
    stripe_payment_method_id: quote.stripePaymentMethodId, principal_cents: input.principalCents,
    surcharge_cents: quote.surchargeCents, actor_id: input.actorId,
    disclosure_channel: input.customerConfirmation ? "customer_confirmation" : "staff_confirmed_notice",
  };
  const { error } = await createAdminClient().from("policy_fee_surcharge_disclosures").insert(record);
  if (error && error.code !== "23505") throw error;
  const frozen = await loadPolicySurchargeDisclosure(input.key);
  if (!frozen || Object.entries(record).some(([key, val]) => frozen[key as keyof Disclosure] !== val)) throw new Error("Prior disclosure no longer matches this payment.");
}

export async function policySurchargeIntentParams(input: { key: string; claimId: string; baseCents: number; stripePaymentMethodId: string }) {
  const frozen = await loadPolicySurchargeDisclosure(input.key);
  if (!frozen) return { amount: input.baseCents, surchargeCents: 0, options: {} };
  if (frozen.claim_id !== input.claimId || frozen.principal_cents !== input.baseCents ||
      frozen.stripe_payment_method_id !== input.stripePaymentMethodId) throw new Error("Policy fee no longer matches its disclosure.");
  // Verify authorization still exists; never increase a disclosed fee, including on retries.
  const { data, error } = await createAdminClient().from("policy_card_surcharge_consents")
    .select("id").eq("id", frozen.consent_id).is("revoked_at", null).maybeSingle();
  if (error || !data || !await readActivePolicySurchargeRate()) throw new Error("Policy surcharge authorization is no longer available.");
  const current = await quotePolicySurcharge({ customerId: frozen.customer_id, paymentMethodId: frozen.payment_method_id,
    principalCents: input.baseCents });
  if (current.surchargeCents !== frozen.surcharge_cents || current.stripePaymentMethodId !== input.stripePaymentMethodId) throw new Error("Surcharge eligibility changed.");
  return { amount: input.baseCents + frozen.surcharge_cents, surchargeCents: frozen.surcharge_cents,
    amount_details: { surcharge: { amount: frozen.surcharge_cents, enforce_validation: "enabled" as const } },
    options: { apiVersion: SURCHARGE_API_VERSION } };
}

/** Reconstruct from the immutable disclosure and confirmed Stripe amount (also
 * works during recovery and after the rate has changed or been turned off). */
export async function policySurchargeReceipt(input: { stripe: Stripe; intentId: string | null; key: string; claimId: string; principalCents: number }) {
  if (!input.intentId) return { surcharge: null, total: input.principalCents / 100 };
  const frozen = await loadPolicySurchargeDisclosure(input.key);
  const fee = frozen?.surcharge_cents ?? 0;
  if (frozen && (frozen.claim_id !== input.claimId || frozen.principal_cents !== input.principalCents)) throw new Error("Invalid disclosure.");
  const intent = await input.stripe.paymentIntents.retrieve(input.intentId, {}, fee ? { apiVersion: SURCHARGE_API_VERSION } : {});
  const actual = (intent as unknown as { amount_details?: { surcharge?: { amount?: number } } }).amount_details?.surcharge?.amount ?? 0;
  if (intent.status !== "succeeded" || intent.amount_received !== input.principalCents + fee || (fee && actual !== fee)) throw new Error("Stripe total requires review.");
  const surcharge: ChargeLineItem | null = fee ? { id: feeId, catalogId: feeId, label: feeLabel, amount: fee / 100, referralCategory: "other_ineligible" } : null;
  return { surcharge, total: (input.principalCents + fee) / 100 };
}
