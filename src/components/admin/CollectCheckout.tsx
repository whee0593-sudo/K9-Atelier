"use client";
import { checkoutFee, feeId, feeLabel, isReservedFee } from "@/lib/charges/credit-card-fee";
import { ChargeServiceRows as CustomerBillItems } from "./ChargeServiceRows";
export { ChargeServiceRows as CustomerBillItems } from "./ChargeServiceRows";

import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChargeMoneyWithList } from "@/components/admin/ChargeMoneyWithList";
import { catalogLinePatch, listedAmountIfChanged } from "@/lib/charges/list-amount";
import { formatChargeLineMoney, formatChargeMoney, sumLineItems } from "@/lib/charges/money";
import { getCatalogItemDisplayLabel } from "@/lib/service-display";
import {
  centsToDollars,
  eligibleServiceCents,
  quoteReferralApplication,
  type ReferralApplyMode,
} from "@/lib/referrals/eligible";
import type { ReferralChargeCategory } from "@/lib/charges/types";
import {
  hourlyAmountFromTimes,
  hourlyRateForCatalogId,
} from "@/lib/charges/hourly";
import { HourlyVisitTimer } from "@/components/admin/HourlyVisitTimer";
import { ChargeReceiptActions } from "@/components/admin/ChargeReceiptActions";
import { ChargeReceiptLetter } from "@/components/admin/ChargeReceiptLetter";
import { AddCardForm } from "@/components/account/PaymentMethodsManager";
import { createStaffPaymentSetupIntent, saveStaffPaymentSetupIntent } from "@/lib/payments/client";
import { ChargeRefundForm } from "@/components/admin/ChargeRefundForm";
import { NoShowEvidencePanel } from "@/components/admin/NoShowEvidencePanel";
import {
  noShowPaymentNotice,
  openCardPayment,
} from "@/lib/policy-fees/stripe-lookup";
import { formatVisitBillDate } from "@/lib/charges/receipt-view";
import { manualCardWallets } from "@/lib/payments/card-wallets";
import {
  acquirePaymentSubmission,
  customerFacingStripeMessage,
  releasePaymentSubmission,
  sanitizeCustomerPaymentError,
} from "@/lib/charges/saved-card-payment";
import {
  buildCollectChargePaymentFields,
  collectReceiptPaymentLabel,
} from "@/lib/charges/tender";
import { shouldShowCollectReferralCode } from "@/lib/referrals/collect-code";
import type { ChargeTender } from "@/lib/charges/types";
import type {
  AppointmentChargeRecord,
  CatalogChargeItem,
  ChargeKind,
  ChargeLineItem,
  CollectContext,
} from "@/lib/charges/types";
import { buildPreviewCollectContext } from "@/lib/charges/preview";
import { ServiceCategoryPicker } from "@/components/admin/ServiceCategoryPicker";
import {
  formatPaymentMethodLabel,
  type PaymentMethodRecord,
} from "@/lib/payments/types";

const TIP_PERCENTS = ["15", "20"] as const;
type TipMode = (typeof TIP_PERCENTS)[number] | "custom";

const stripePromiseCache = new Map<string, Promise<Stripe | null>>();

function reportStripeCheckoutError(error: unknown) {
  console.error("checkout stripe client error:", error);
  const record =
    error && typeof error === "object"
      ? (error as {
          type?: unknown;
          code?: unknown;
          decline_code?: unknown;
          message?: unknown;
          requestId?: unknown;
          request_id?: unknown;
        })
      : null;
  const payload = {
    type: record?.type ?? null,
    code: record?.code ?? null,
    declineCode: record?.decline_code ?? null,
    message: record?.message ?? (error instanceof Error ? error.message : null),
    requestId: record?.requestId ?? record?.request_id ?? null,
  };
  void fetch("/api/admin/charges/client-error", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch((logError) => {
    console.error("checkout stripe client error log failed:", logError);
  });
}

function stripePromiseFor(publishableKey: string) {
  const existing = stripePromiseCache.get(publishableKey);
  if (existing) return existing;
  const promise = loadStripe(publishableKey, { locale: "en" });
  stripePromiseCache.set(publishableKey, promise);
  return promise;
}

function newLineId() {
  return crypto.randomUUID();
}

function paidChargeForKind(
  charges: AppointmentChargeRecord[],
  chargeKind: ChargeKind,
) {
  const matches = charges.filter((charge) => charge.kind === chargeKind);
  return matches.find((charge) => charge.billSnapshot) ?? matches[0] ?? null;
}

type Step = "review" | "pay" | "receipt" | "refund";

export function CollectCheckout({
  appointmentId,
  kind,
  preview = false,
  previewFirstVisit = false,
  previewSurchargeBasisPoints,
  initialStep = "review",
  brandLinks,
}: {
  appointmentId: string;
  kind: ChargeKind;
  preview?: boolean;
  previewFirstVisit?: boolean;
  previewSurchargeBasisPoints?: number;
  initialStep?: Step;
  brandLinks?: {
    websiteUrl: string;
    instagramUrl: string | null;
    googleReviewUrl: string | null;
  };
}) {
  const [context, setContext] = useState<CollectContext | null>(null);
  const [lineItems, setLineItems] = useState<ChargeLineItem[]>([]);
  const [methods, setMethods] = useState<PaymentMethodRecord[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [useNewCard, setUseNewCard] = useState(false);
  const [useCash, setUseCash] = useState(false);
  const [useZelle, setUseZelle] = useState(false);
  const [chargedTender, setChargedTender] = useState<ChargeTender>("card");
  const [tipMode, setTipMode] = useState<TipMode | null>(null);
  const [customTip, setCustomTip] = useState("0");
  const [step, setStep] = useState<Step>(initialStep);
  const [chargeId, setChargeId] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checkoutTextStatus, setCheckoutTextStatus] = useState<"idle" | "sending" | "sent">("idle");
  const checkoutTextLock = useRef(false);
  const paymentLock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [serviceStartedAt, setServiceStartedAt] = useState<string | null>(null);
  const [serviceEndedAt, setServiceEndedAt] = useState<string | null>(null);
  const [paidCharge, setPaidCharge] = useState<AppointmentChargeRecord | null>(
    null,
  );
  const [chargedMethodId, setChargedMethodId] = useState<string | null>(null);
  const [receiptSentTo, setReceiptSentTo] = useState<string | null>(null);
  const [refundPending, setRefundPending] = useState(false);
  const [noShowConfirmed, setNoShowConfirmed] = useState(false);
  const [paymentState, setPaymentState] = useState<string | null>(null);
  const [referralMode, setReferralMode] = useState<ReferralApplyMode>("none");
  const [referralCustom, setReferralCustom] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [referralCodeStatus, setReferralCodeStatus] = useState<
    "idle" | "applied" | "invalid"
  >("idle");
  const [referralCodeMessage, setReferralCodeMessage] = useState<string | null>(
    null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (preview) {
      const body = buildPreviewCollectContext({
        paid: initialStep === "receipt" || initialStep === "refund",
        firstVisit: previewFirstVisit,
        surchargeBasisPoints: previewSurchargeBasisPoints,
      });
      setContext(body);
      setLineItems(
        kind === "no_show"
          ? [
              {
                id: newLineId(),
                label: "No-show fee",
                amount: body.appointment.estimatedTotal ?? 0,
                listAmount: body.appointment.estimatedTotal ?? 0,
                catalogId: "no-show",
              },
            ]
          : body.lineItems,
      );
      setMethods(body.methods);
      setSelectedMethodId(body.selectedPaymentMethodId);
      setServiceStartedAt(body.appointment.serviceStartedAt);
      setServiceEndedAt(body.appointment.serviceEndedAt);
      const previewPaid =
        paidChargeForKind(body.paidCharges, kind) ??
        (kind === "no_show" && (initialStep === "refund" || initialStep === "receipt")
          ? {
              id: "preview-no-show",
              appointmentId,
              kind,
              status: "paid" as const,
              lineItems: [
                {
                  id: "preview-no-show-line",
                  label: "No-show fee",
                  amount: body.appointment.estimatedTotal ?? 0,
                },
              ],
              subtotal: body.appointment.estimatedTotal ?? 0,
              tipAmount: 0,
              total: body.appointment.estimatedTotal ?? 0,
              receiptChannel: null,
              paidAt: "2026-07-08T15:10:00.000Z",
              refundedAmount: 0,
              paymentMethodId: body.selectedPaymentMethodId,
              tender: "cash" as const,
            }
          : null);
      setPaidCharge(previewPaid);
      if (previewPaid) setChargeId(previewPaid.id);
      if (previewPaid) {
        setChargedMethodId(previewPaid.paymentMethodId ?? body.selectedPaymentMethodId);
        setChargedTender(previewPaid.tender ?? "card");
      }
      const existingCode = body.referral?.referralCode?.trim() ?? "";
      setReferralCode(existingCode);
      setReferralCodeStatus(existingCode ? "applied" : "idle");
      setReferralCodeMessage(
        existingCode ? "Referral code already on file for this household." : null,
      );
      setLoading(false);
      return;
    }
    try {
      const response = await fetch(`/api/admin/collect/${appointmentId}`, {
        credentials: "include",
      });
      const body = (await response.json()) as CollectContext & { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not load this appointment.");
        return;
      }
      setContext(body);
      setLineItems(
        kind === "no_show"
          ? [
              {
                id: newLineId(),
                label: "No-show fee",
                amount: body.appointment.estimatedTotal ?? 0,
                listAmount: body.appointment.estimatedTotal ?? 0,
                catalogId: "no-show",
              },
            ]
          : body.lineItems,
      );
      setMethods(body.methods);
      setSelectedMethodId(body.selectedPaymentMethodId);
      setServiceStartedAt(body.appointment.serviceStartedAt);
      setServiceEndedAt(body.appointment.serviceEndedAt);
      const loadedPaid = paidChargeForKind(body.paidCharges ?? [], kind);
      setPaidCharge(loadedPaid);
      if (loadedPaid) {
        setChargeId(loadedPaid.id);
        setChargedMethodId(loadedPaid.paymentMethodId ?? null);
        setChargedTender(loadedPaid.tender ?? "card");
      }
      const existingCode = body.referral?.referralCode?.trim() ?? "";
      setReferralCode(existingCode);
      setReferralCodeStatus(existingCode ? "applied" : "idle");
      setReferralCodeMessage(
        existingCode ? "Referral code already on file for this household." : null,
      );
      if (kind === "no_show") {
        const feeResponse = await fetch(
          `/api/admin/policy-fees?appointmentId=${appointmentId}`,
          { credentials: "include" },
        );
        if (feeResponse.ok) {
          const feeBody = (await feeResponse.json()) as {
            payment?: { state?: string | null } | null;
          };
          setPaymentState(feeBody.payment?.state ?? null);
        }
      }
    } catch {
      setError("Could not load this appointment.");
    } finally {
      setLoading(false);
    }
  }, [appointmentId, kind, preview, previewFirstVisit, previewSurchargeBasisPoints, initialStep]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!serviceStartedAt || serviceEndedAt) return;
    function syncHourlyAmount() {
      setLineItems((current) =>
        current.map((item) => {
          const rate = hourlyRateForCatalogId(item.catalogId);
          if (!rate || !serviceStartedAt) return item;
          return {
            ...item,
            amount: hourlyAmountFromTimes(
              serviceStartedAt,
              serviceEndedAt,
              rate,
            ),
          };
        }),
      );
    }
    syncHourlyAmount();
    const timer = window.setInterval(syncHourlyAmount, 1000);
    return () => window.clearInterval(timer);
  }, [serviceStartedAt, serviceEndedAt]);

  const subtotal = sumLineItems(lineItems);
  const tipAmount =
    kind === "no_show" || tipMode == null
      ? 0
      : tipMode === "custom"
        ? Math.max(0, Number(customTip) || 0)
        : centsToDollars((eligibleServiceCents(lineItems) * Number(tipMode)) / 100);
  const referralQuote = quoteReferralApplication({
    lineItems,
    tipAmount,
    availableCreditCents: context?.referral?.availableCreditCents ?? 0,
    mode: kind === "service" ? referralMode : "none",
    customDollars: Number(referralCustom) || 0,
    applyNewClientDiscount: Boolean(
      kind === "service" && context?.referral?.applyNewClientDiscount,
    ),
  });
  const liveSurcharge = !preview && Boolean(kind === "no_show" ? context?.activePolicySurchargeBasisPoints : kind === "service" ? context?.activeSurchargeBasisPoints : 0);
  const quoteRequest = JSON.stringify({ appointmentId, kind, lineItems, tipAmount,
    referralMode, referralCustomDollars: Number(referralCustom) || 0 });
  const quoteKey = JSON.stringify([quoteRequest, methods.map(method => method.id), context?.activeSurchargeBasisPoints]);
  const [liveQuote, setLiveQuote] = useState<{ key: string; fees: Record<string, number>; dueCents: number; error?: boolean } | null>(null);
  useEffect(() => {
    if (!liveSurcharge || step !== "pay") return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/admin/charges/surcharge-quote", {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: quoteRequest, signal: abort.signal,
        });
        if (!response.ok) throw new Error("Quote failed");
        const body = await response.json();
        if (!abort.signal.aborted) setLiveQuote({ key: quoteKey, fees: body.fees, dueCents: body.dueCents });
      } catch {
        if (!abort.signal.aborted) setLiveQuote({ key: quoteKey, fees: {}, dueCents: -1, error: true });
      }
    }, 350);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [liveSurcharge, step, quoteKey, quoteRequest]);
  const currentQuote = liveQuote?.key === quoteKey && liveQuote.dueCents === referralQuote.dueCents ? liveQuote : null;
  const selectedFee = !useCash && !useZelle && !useNewCard && selectedMethodId ? currentQuote?.fees[selectedMethodId] : undefined;
  const quoteBlocked = liveSurcharge && !useCash && !useZelle && !useNewCard && selectedFee === undefined;
  const simulatedFee = checkoutFee({
    kind,
    funding: useCash || useZelle || useNewCard ? undefined :
      methods.find(method => method.id === selectedMethodId)?.funding,
    dueCents: referralQuote.dueCents,
    rateBasisPoints: context?.previewSurchargeBasisPoints,
    approvedBasisPoints: preview ? context?.previewSurchargeBasisPoints ?? null : null,
    surcharge: preview ? { status: "available", maximum_amount: Math.floor(referralQuote.dueCents * (context?.previewSurchargeBasisPoints ?? 0) / 10000) } : null,
  });
  const fee = preview ? simulatedFee : liveSurcharge && selectedFee && selectedFee > 0
    ? { id: feeId, catalogId: feeId, label: feeLabel, amount: centsToDollars(selectedFee), referralCategory: "other_ineligible" as const }
    : null;
  const payableItems = fee ? [...lineItems, fee] : lineItems;
  const feeCents = Math.round((fee?.amount ?? 0) * 100);
  const payableSubtotal = centsToDollars(Math.round(subtotal * 100) + feeCents);
  const total = kind === "no_show" ? centsToDollars(Math.round(subtotal * 100) + feeCents) : centsToDollars(referralQuote.dueCents + feeCents);
  const [surchargeNoticeConfirmed, setSurchargeNoticeConfirmed] = useState(false);
  useEffect(() => setSurchargeNoticeConfirmed(false), [quoteKey, selectedMethodId, feeCents]);
  const alreadyPaid = Boolean(paidCharge || context?.paidKinds.includes(kind));

  useEffect(() => {
    if (alreadyPaid && step === "review") setStep("receipt");
  }, [alreadyPaid, step]);

  const receiptCharge: AppointmentChargeRecord | null =
    paidCharge ??
    (chargeId
      ? {
          id: chargeId,
          appointmentId,
          kind,
          status: "paid",
          lineItems: payableItems,
          subtotal: payableSubtotal,
          tipAmount,
          total,
          receiptChannel: null,
          paidAt: new Date().toISOString(),
          refundedAmount: 0,
          paymentMethodId: useCash || useZelle ? null : selectedMethodId,
          tender: useZelle ? "zelle" : useCash ? "cash" : "card",
        }
      : null);

  function updateItem(id: string, patch: Partial<ChargeLineItem>) {
    setLineItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function addCatalogItem(catalog: CatalogChargeItem) {
    if (catalog.suggestedAmount == null && catalog.id !== "dematting-brush-out") return;
    const patch = catalogLinePatch(catalog);
    if (patch.amount == null) return;
    const { amount, ...rest } = patch;
    setLineItems((current) => [
      ...current,
      {
        id: newLineId(),
        ...rest,
        amount,
        referralCategory:
          catalog.id === "travel-fee"
            ? "travel_fee"
            : catalog.id === "behavior-fee" || catalog.id === "flea-tick-fee"
              ? "special_handling"
              : "eligible_service",
      },
    ]);
  }

  function addCustomItem() {
    setLineItems((current) => [
      ...current,
      {
        id: newLineId(),
        label: "Additional care",
        amount: 0,
        referralCategory: "other_ineligible",
      },
    ]);
  }

  async function applyReferralCode(codeInput?: string) {
    const code = (codeInput ?? referralCode).trim();
    if (!code) {
      setReferralCodeStatus("idle");
      setReferralCodeMessage(null);
      return;
    }
    if (!context) return;

    if (preview) {
      setContext({
        ...context,
        referral: {
          availableCreditCents: context.referral?.availableCreditCents ?? 0,
          applyNewClientDiscount: true,
          canUseCredit: false,
          referralCode: code.toUpperCase(),
          canEnterReferralCode: true,
        },
      });
      setReferralCode(code.toUpperCase());
      setReferralCodeStatus("applied");
      setReferralCodeMessage(
        "Referral code applied. First-visit 10% will be calculated on eligible services.",
      );
      setReferralMode("none");
      setError(null);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/collect/${appointmentId}/referral`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        },
      );
      const body = (await response.json()) as {
        error?: string;
        message?: string;
        referral?: NonNullable<CollectContext["referral"]>;
      };
      if (!response.ok || !body.referral) {
        setReferralCodeStatus("invalid");
        setReferralCodeMessage(body.error ?? "Could not apply this referral code.");
        setError(body.error ?? "Could not apply this referral code.");
        return;
      }
      setContext({
        ...context,
        referral: body.referral,
      });
      setReferralCode(body.referral.referralCode ?? code.toUpperCase());
      setReferralCodeStatus("applied");
      setReferralCodeMessage(
        body.message ??
          "Referral code applied. First-visit 10% will be calculated on eligible services.",
      );
      if (body.referral.applyNewClientDiscount) {
        setReferralMode("none");
      }
    } catch {
      setReferralCodeStatus("invalid");
      setReferralCodeMessage("Could not apply this referral code.");
      setError("Could not apply this referral code.");
    } finally {
      setBusy(false);
    }
  }

  async function startPayment() {
    if (!context) return;
    if (context.visit?.blockedMessage) {
      setError(context.visit.blockedMessage);
      return null;
    }
    if (quoteBlocked || (liveSurcharge && useNewCard)) return null;
    if (kind === "no_show" && feeCents > 0 && !surchargeNoticeConfirmed) { setError("Disclose the total and offer another payment method before collecting."); return null; }
    if (!acquirePaymentSubmission(paymentLock)) return null;
    if (preview) {
      try {
        const nextCharge: AppointmentChargeRecord = {
          id: "preview-charge",
          appointmentId,
          kind,
          status: "paid",
          lineItems: payableItems,
          subtotal: payableSubtotal,
          tipAmount,
          total,
          receiptChannel: null,
          paidAt: new Date().toISOString(),
          refundedAmount: 0,
          paymentMethodId: useCash || useZelle ? null : selectedMethodId,
          tender: useZelle ? "zelle" : useCash ? "cash" : "card",
        };
        setChargeId(nextCharge.id);
        setPaidCharge(nextCharge);
        if (useZelle) {
          setChargedTender("zelle");
          setChargedMethodId(null);
        } else if (useCash) {
          setChargedTender("cash");
          setChargedMethodId(null);
        } else {
          setChargedTender("card");
          if (!useNewCard) setChargedMethodId(selectedMethodId);
        }
        setStep("receipt");
        return;
      } finally {
        releasePaymentSubmission(paymentLock);
      }
    }
    if (kind === "no_show" && useNewCard) {
      setError("Use the card on file, cash, or Zelle for a no-show fee.");
      releasePaymentSubmission(paymentLock);
      return null;
    }
    setBusy(true);
    setError(null);
    try {
      const paymentFields = buildCollectChargePaymentFields(
        useZelle
          ? { tender: "zelle" }
          : useCash
            ? { tender: "cash" }
            : useNewCard
              ? { tender: "card", useNewCard: true }
              : {
                  tender: "card",
                  useNewCard: false,
                  paymentMethodId: selectedMethodId ?? "",
                },
      );
      const response = await fetch("/api/admin/charges", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId,
          kind,
          lineItems,
          tipAmount,
          ...paymentFields,
          ...(liveSurcharge && !useCash && !useZelle ? { expectedSurchargeCents: feeCents, expectedTotalCents: referralQuote.dueCents + feeCents, surchargeNoticeConfirmed } : {}),
          referralMode: kind === "service" ? referralMode : "none",
          referralCustomDollars: Number(referralCustom) || 0,
          referralCode:
            kind === "service" &&
            shouldShowCollectReferralCode(context.referral)
              ? referralCode.trim() || undefined
              : undefined,
        }),
      });
      const body = (await response.json()) as {
        error?: string;
        charge?: AppointmentChargeRecord;
        clientSecret?: string;
        requiresAction?: boolean;
        paymentState?: string | null;
      };
      if (!response.ok) {
        if (body.paymentState && noShowPaymentNotice(body.paymentState)) {
          setPaymentState(body.paymentState);
          setError(null);
          return;
        }
        if (body.paymentState) setPaymentState(body.paymentState);
        setError(
          sanitizeCustomerPaymentError(
            body.error,
            "Could not charge this card.",
          ),
        );
        return;
      }
      if (body.charge?.id) {
        setChargeId(body.charge.id);
        if (body.charge.lineItems && body.charge.total != null) {
          setPaidCharge(body.charge);
        }
      }
      if (useZelle) {
        setChargedTender("zelle");
        setChargedMethodId(null);
      } else if (useCash) {
        setChargedTender("cash");
        setChargedMethodId(null);
      } else {
        setChargedTender("card");
        if (!useNewCard) setChargedMethodId(selectedMethodId);
      }
      if (body.requiresAction && body.clientSecret) {
        if (kind === "no_show") {
          setError(
            "This card needs the customer present. Open Collect payment instead.",
          );
          return null;
        }
        setClientSecret(body.clientSecret);
        if (!useNewCard && context.stripePublishableKey && body.charge?.id) {
          const stripe = await (
            await loadStripe(context.stripePublishableKey, { locale: "en" })
          );
          if (!stripe) {
            setError("Could not verify this card.");
            return null;
          }
          const confirmed = await stripe.confirmCardPayment(body.clientSecret);
          if (confirmed.error || confirmed.paymentIntent?.status !== "succeeded") {
            if (confirmed.error) {
              reportStripeCheckoutError(confirmed.error);
            }
            setError(
              confirmed.error
                ? customerFacingStripeMessage(confirmed.error)
                : "This card could not be charged.",
            );
            return null;
          }
          const confirmResponse = await fetch(
            `/api/admin/charges/${body.charge.id}/confirm`,
            {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                paymentIntentId: confirmed.paymentIntent.id,
              }),
            },
          );
          if (!confirmResponse.ok) {
            setError("Payment needs a moment — please try again.");
            return null;
          }
          setStep("receipt");
          return null;
        }
        return body.clientSecret;
      }
      setStep("receipt");
    } catch {
      setError("Could not charge this card.");
    } finally {
      releasePaymentSubmission(paymentLock);
      setBusy(false);
    }
    return null;
  }

  async function checkNoShowPayment() {
    if (preview) {
      setPaymentState("awaiting_customer");
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/policy-fees", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reconcile-no-show", appointmentId }),
      });
      const body = (await response.json()) as {
        error?: string;
        paymentState?: string | null;
        charge?: AppointmentChargeRecord;
      };
      if (body.charge?.id && body.charge.lineItems) {
        setChargeId(body.charge.id);
        setPaidCharge(body.charge);
        setPaymentState(null);
        setError(null);
        setStep("receipt");
        return;
      }
      const nextState = body.paymentState ?? paymentState;
      setPaymentState(nextState);
      setError(noShowPaymentNotice(nextState) ? null : (body.error ?? null));
    } catch {
      setError("Could not check this payment. Nothing else was charged.");
    } finally {
      setBusy(false);
    }
  }

  async function sendReceiptEmail(email: string) {
    if (preview) {
      setReceiptSentTo(email);
      return;
    }
    if (!chargeId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/charges/${chargeId}/receipt`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not send the email receipt.");
        return;
      }
      setReceiptSentTo(email);
    } catch {
      setError("Could not send the email receipt.");
    } finally {
      setBusy(false);
    }
  }

  async function submitRefund(input: {
    amount: number;
    reason: string;
    confirmFunds: boolean;
    principalCents?: number | null;
  }) {
    if (!receiptCharge) return;
    if (preview) {
      setPaidCharge({
        ...receiptCharge,
        refundedAmount: Math.round(
          ((receiptCharge.refundedAmount ?? 0) + input.amount) * 100,
        ) / 100,
      });
      setStep("receipt");
      return;
    }
    if (!chargeId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/charges/${chargeId}/refund`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = (await response.json()) as {
        error?: string;
        charge?: AppointmentChargeRecord;
        refundPending?: boolean;
      };
      if (!response.ok || !body.charge) {
        setError(body.error ?? "Could not refund this payment.");
        return;
      }
      setPaidCharge(body.charge);
      if (body.refundPending) {
        setRefundPending(true);
        return;
      }
      setRefundPending(false);
      setStep("receipt");
    } catch {
      setError("Could not refund this payment.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <p className="font-body text-sm text-taupe">Preparing today’s bill…</p>
    );
  }

  if (!context) {
    return (
      <div>
        <p className="font-body text-sm text-red-800">{error}</p>
        <Link href="/admin/appointments" className="mt-4 inline-block text-sm underline">
          Back to appointments
        </Link>
      </div>
    );
  }

  const appointment = context.appointment;

  return (
    <div className="mx-auto w-full max-w-[560px]">
      {preview ? (
        <p className="mb-4 rounded-xl border border-champagne bg-cream px-4 py-2 text-center text-xs uppercase tracking-[0.16em] text-taupe">
          Preview only · no charge
        </p>
      ) : null}
      {error ? (
        <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {!alreadyPaid && step === "review" ? (
        <section>
          <p className="font-body text-[10px] font-medium uppercase tracking-[0.18em] text-taupe">
            Staff review
          </p>
          <h1 className="font-display mt-3 text-4xl text-ink">
            {kind === "no_show" ? "Charge no-show" : "Review charges"}
          </h1>
          <p className="font-body mt-3 text-sm text-taupe">
            {context.visit
              ? `${context.visit.customerName} · ${formatVisitBillDate(context.visit.serviceDate)} · ${context.visit.arrivalLabel}`
              : `${appointment.petName}${appointment.customerName ? ` · ${appointment.customerName}` : ""}`}
          </p>
          {context.visit ? (
            <p className="font-body mt-1 text-sm text-taupe">
              {context.visit.servicedDogCount}{" "}
              {context.visit.servicedDogCount === 1 ? "dog" : "dogs"}
            </p>
          ) : null}
          {context.petWeightStatus === "missing" ? (
            <p className="font-body mt-3 text-sm text-red-800">
              This dog has no weight on file. Suggested grooming prices stay hidden until a weight is saved.
            </p>
          ) : null}
          {context.visit?.blockedMessage ? (
            <p className="font-body mt-3 text-sm text-red-800">
              {context.visit.blockedMessage}
            </p>
          ) : null}

          {kind === "no_show" ? (
            <ul className="mt-8 space-y-3">
              {lineItems.map((item) => (
                <li
                  key={item.id}
                  className="flex justify-between gap-4 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 font-body text-sm text-ink"
                >
                  <span>{item.label}</span>
                  <span>{formatChargeLineMoney(item)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {kind === "no_show" && !noShowConfirmed ? (
            <p className="font-body mt-3 text-sm text-taupe">
              The visit estimate is not the no-show fee. Confirm the evidence to use the amount below.
            </p>
          ) : null}
          {kind !== "no_show" ? (
            <>
              <div className="mt-6 overflow-hidden rounded-2xl border border-lavender/40 bg-cream">
                <ul className="divide-y divide-lavender/40 px-4">
                  {lineItems.map((item) => (
                    <li key={item.id} className="flex justify-between gap-4 py-3 text-sm text-ink">
                      <span>
                        {item.label}
                        {item.petName && (context.visit?.servicedDogCount ?? 0) > 1 ? (
                          <span className="block text-xs text-taupe">{item.petName}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0">{formatChargeLineMoney(item)}</span>
                    </li>
                  ))}
                </ul>
                <div className="font-display flex justify-between gap-4 bg-lavender/15 px-4 py-3 text-2xl text-ink">
                  <span>Total</span>
                  <span>{formatChargeMoney(subtotal)}</span>
                </div>
              </div>
              <details open={kind === "cancellation" ? true : undefined} className="mt-4 rounded-sm border border-lavender/40 px-4">
                <summary className="min-h-11 cursor-pointer py-3 text-sm text-deep-lavender">
                  Edit charges
                </summary>
                {context.visit ? <p className="mt-4 text-sm text-taupe">Travel fee is saved for the whole visit. To change it, open Appointment details, save the fee and reload checkout.</p> : null}
                <ul className="mt-8 space-y-4">
                  {lineItems.map((item, index) => (
                    <li
                      key={item.id}
                      className="rounded-2xl border border-lavender/40 bg-cream p-4"
                    >
                      {index === 0 && item.catalogId !== "travel-fee" && (context.catalogGroups?.length ?? 0) > 0 ? (
                        <ServiceCategoryPicker
                          groups={context.catalogGroups ?? []}
                          selectedId={item.catalogId}
                          selectedLabel={item.label}
                          onSelect={(catalog) =>
                            updateItem(item.id, catalogLinePatch(catalog))
                          }
                        />
                      ) : (
                        <input
                          value={item.label}
                          readOnly={Boolean(context.visit && item.catalogId === "travel-fee")}
                          onChange={(event) =>
                            updateItem(item.id, { label: event.target.value })
                          }
                          className="w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm text-ink"
                        />
                      )}
                      {hourlyRateForCatalogId(item.catalogId) != null ? (
                        <HourlyVisitTimer
                          appointmentId={appointmentId}
                          preview={preview}
                          rate={hourlyRateForCatalogId(item.catalogId) ?? 160}
                          startedAt={serviceStartedAt}
                          endedAt={serviceEndedAt}
                          timeZone={appointment.timezone}
                          onTimesChange={({ startedAt, endedAt }) => {
                            setServiceStartedAt(startedAt);
                            setServiceEndedAt(endedAt);
                            const rate = hourlyRateForCatalogId(item.catalogId);
                            if (!rate || !startedAt) return;
                            updateItem(item.id, {
                              amount: hourlyAmountFromTimes(startedAt, endedAt, rate),
                            });
                          }}
                        />
                      ) : null}
                      <div className="mt-3 flex items-center gap-3">
                        <label className="font-body text-xs text-taupe">
                          Amount
                          <input
                            type="number"
                            min="0"
                            max="5000"
                            step={hourlyRateForCatalogId(item.catalogId) ? "1" : "0.01"}
                            value={item.amount}
                            readOnly={Boolean(context.visit && item.catalogId === "travel-fee")}
                            onChange={(event) => {
                              const amount = Math.min(5000, Math.max(0, Number(event.target.value) || 0));
                              updateItem(item.id, {
                                amount: hourlyRateForCatalogId(item.catalogId) ? Math.ceil(amount) : amount,
                              });
                            }}
                          className="mt-1 w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm text-ink"
                        />
                        </label>
                        {listedAmountIfChanged(item) != null ? (
                          <ChargeMoneyWithList item={item} className="mt-5 text-sm text-ink" />
                        ) : null}
                        <label className="font-body text-xs text-taupe">
                          Referral
                          <select
                            value={item.referralCategory ?? "other_ineligible"}
                            disabled={Boolean(context.visit && item.catalogId === "travel-fee")}
                            onChange={(event) =>
                              updateItem(item.id, {
                                referralCategory: event.target
                                  .value as ReferralChargeCategory,
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm text-ink"
                          >
                            <option value="eligible_service">Eligible service</option>
                            <option value="travel_fee">Travel fee</option>
                            <option value="special_handling">Special handling</option>
                            <option value="gratuity">Gratuity</option>
                            <option value="other_ineligible">Not eligible</option>
                          </select>
                        </label>
                        <button
                          type="button"
                          disabled={Boolean(context.visit && item.catalogId === "travel-fee")}
                          onClick={() =>
                            setLineItems((current) =>
                              current.filter((entry) => entry.id !== item.id),
                            )
                          }
                          className="mt-5 text-sm text-red-800 underline"
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="my-6 flex flex-col gap-3">
                  <label className="font-body text-sm text-taupe">
                    Add a service
                    <select
                      defaultValue=""
                      onChange={(event) => {
                        const catalog = (context.catalogGroups ?? [])
                          .flatMap((group) => group.items)
                          .find((item) => item.id === event.target.value);
                        if (catalog) addCatalogItem(catalog);
                        event.target.value = "";
                      }}
                      className="mt-1 w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm text-ink"
                    >
                      <option value="">Choose a service to add</option>
                      {(context.catalogGroups ?? []).map((group) => (
                        <optgroup key={group.id} label={group.name}>
                          {group.items.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                              {item.suggestedAmount != null
                                ? ` · ${formatChargeMoney(item.suggestedAmount)}`
                                : ""}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={addCustomItem}
                    className="text-left text-sm text-ink underline"
                  >
                    Add a custom line
                  </button>
                </div>
              </details>
            </>
          ) : (
            <p className="font-display mt-8 text-3xl text-ink">
              {formatChargeMoney(subtotal)}
            </p>
          )}

          {kind === "no_show" ? (
            <NoShowEvidencePanel
              appointmentId={appointmentId}
              preview={preview}
              onReady={(charged) => {
                setNoShowConfirmed(true);
                setLineItems([
                  {
                    id: lineItems[0]?.id ?? newLineId(),
                    label: "No-show fee",
                    amount: charged,
                    listAmount: charged,
                    catalogId: "no-show",
                  },
                ]);
              }}
            />
          ) : null}

          {kind === "no_show" ? (
            <div className="mt-6 space-y-2">
              <p className="font-body text-[10px] font-medium uppercase tracking-[0.18em] text-taupe">
                Charge saved card
              </p>
              {methods.length === 0 ? (
                <p className="font-body text-sm text-red-800">
                  This guest has no card on file.
                </p>
              ) : (
                methods.map((method) => (
                  <label
                    key={method.id}
                    className="flex items-center gap-3 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 text-sm"
                  >
                    <input
                      type="radio"
                      name="no-show-card"
                      checked={selectedMethodId === method.id}
                      onChange={() => setSelectedMethodId(method.id)}
                    />
                    {formatPaymentMethodLabel(method)}
                  </label>
                ))
              )}
            </div>
          ) : null}

          {kind === "service" ? (
            <button
              type="button"
              disabled={busy || checkoutTextStatus !== "idle"}
              onClick={async () => {
                if (checkoutTextLock.current || checkoutTextStatus !== "idle") return;
                if (preview) {
                  setCheckoutTextStatus("sent");
                  return;
                }
                checkoutTextLock.current = true;
                setCheckoutTextStatus("sending");
                setError(null);
                try {
                  const response = await fetch(
                    `/api/admin/appointments/${appointmentId}/checkout-text`,
                    { method: "POST", credentials: "include" },
                  );
                  const body = await response.json();
                  if (!response.ok || body.sent !== true) {
                    throw new Error(body.error ?? "Could not send the check out text. Try again.");
                  }
                  setCheckoutTextStatus("sent");
                } catch (failure) {
                  setError(failure instanceof Error ? failure.message : "Could not send the check out text. Try again.");
                  setCheckoutTextStatus("idle");
                } finally {
                  checkoutTextLock.current = false;
                }
              }}
              className="mt-3 min-h-11 w-full rounded-sm border border-lavender/40 px-4 py-2 text-sm text-deep-lavender disabled:opacity-50"
            >
              {checkoutTextStatus === "sent" ? "Text Sent" : checkoutTextStatus === "sending" ? "Sending…" : "Send Text"}
            </button>
          ) : null}
          <button
            type="button"
            disabled={
              busy ||
              lineItems.every(isReservedFee) ||
              Boolean(context.visit?.blockedMessage) ||
              (kind === "no_show" && !preview && !noShowConfirmed)
            }
            onClick={() => {
              setLineItems(items => items.filter(item => !isReservedFee(item)));
              setStep("pay");
            }}
            className="mt-6 w-full rounded-sm bg-deep-lavender px-6 py-4 text-[11px] font-medium uppercase tracking-[0.16em] text-ivory disabled:opacity-50"
          >
            {kind === "no_show" ? "Continue to payment" : "Present to customer"}
          </button>
        </section>
      ) : null}

      {step === "pay" && context ? (
        <PayStep
          kind={kind}
          context={context}
          lineItems={payableItems}
          subtotal={payableSubtotal}
          tipMode={tipMode}
          customTip={customTip}
          tipAmount={tipAmount}
          total={total}
          referralQuote={referralQuote}
          referralMode={referralMode}
          referralCustom={referralCustom}
          referralCode={referralCode}
          referralCodeStatus={referralCodeStatus}
          referralCodeMessage={referralCodeMessage}
          methods={methods}
          selectedMethodId={selectedMethodId}
          useNewCard={useNewCard}
          useCash={useCash}
          useZelle={useZelle}
          busy={busy}
          clientSecret={clientSecret}
          chargeId={chargeId}
          onTipMode={setTipMode}
          onCustomTip={setCustomTip}
          onReferralMode={setReferralMode}
          onReferralCustom={setReferralCustom}
          onReferralCodeChange={(value) => {
            setReferralCode(value.toUpperCase());
            setReferralCodeStatus("idle");
            setReferralCodeMessage(null);
          }}
          onApplyReferralCode={() => void applyReferralCode()}
          onSelectMethod={(id) => {
            setSelectedMethodId(id);
            setUseNewCard(false);
            setUseCash(false);
            setUseZelle(false);
          }}
          onUseNewCard={() => {
            setUseNewCard(true);
            setUseCash(false);
            setUseZelle(false);
            setSelectedMethodId(null);
          }}
          onUseCash={() => {
            setUseCash(true);
            setUseZelle(false);
            setUseNewCard(false);
            setSelectedMethodId(null);
          }}
          onUseZelle={() => {
            setUseZelle(true);
            setUseCash(false);
            setUseNewCard(false);
            setSelectedMethodId(null);
          }}
          onBack={() => setStep("review")}
          onPay={() => startPayment()}
          paymentNotice={kind === "no_show" ? noShowPaymentNotice(paymentState) : null}
          paymentBlocked={quoteBlocked || (kind === "no_show" && openCardPayment(paymentState))}
          surchargeFees={currentQuote?.fees}
          policySurchargeNoticeRequired={kind === "no_show" && feeCents > 0}
          surchargeNoticeConfirmed={surchargeNoticeConfirmed}
          onSurchargeNoticeConfirmed={setSurchargeNoticeConfirmed}
          surchargeQuoteMessage={quoteBlocked ? liveQuote?.key === quoteKey && (liveQuote.error || liveQuote.dueCents !== referralQuote.dueCents) ? "Unable to verify card surcharge. Reload checkout or select cash or Zelle." : "Checking card surcharge…" : null}
          onCardSaved={(method) => {
            setMethods(current => [...current.filter(item => item.id !== method.id), method]);
            setSelectedMethodId(method.id); setUseNewCard(false); setUseCash(false); setUseZelle(false);
            setLiveQuote(null);
          }}
          onCheckPayment={kind === "no_show" ? () => void checkNoShowPayment() : undefined}
          onPaid={() => setStep("receipt")}
          onError={setError}
          onBusy={setBusy}
        />
      ) : null}

      {step === "receipt" && receiptCharge ? (
        <section>
          {context.visit?.blockedMessage && !receiptCharge.billSnapshot ? (
            <p className="font-body mb-4 text-sm text-red-800">
              {context.visit.blockedMessage}
            </p>
          ) : null}
          <ChargeReceiptLetter
            appointment={appointment}
            charge={receiptCharge}
            paymentMethodLabel={collectReceiptPaymentLabel({
              tender: paidCharge?.tender ?? chargedTender,
              method: methods.find((method) => method.id === chargedMethodId) ?? null,
            })}
            websiteUrl={brandLinks?.websiteUrl}
            instagramUrl={brandLinks?.instagramUrl}
            googleReviewUrl={brandLinks?.googleReviewUrl}
          />
          <ChargeReceiptActions
            customerEmail={appointment.customerEmail}
            busy={busy}
            key={receiptCharge.id}
            sentTo={receiptSentTo}
            onSendEmail={(email) => void sendReceiptEmail(email)}
          />
        </section>
      ) : null}

      {step === "refund" && receiptCharge ? (
        <ChargeRefundForm
          charge={receiptCharge}
          busy={busy}
          tender={receiptCharge.tender ?? chargedTender}
          refundPending={refundPending}
          onBack={() => setStep("receipt")}
          onRefund={(input) => void submitRefund(input)}
        />
      ) : null}
    </div>
  );
}

export function PayStep({
  kind,
  context,
  lineItems,
  subtotal,
  tipMode,
  customTip,
  tipAmount,
  total,
  referralQuote,
  referralMode,
  referralCustom,
  referralCode,
  referralCodeStatus,
  referralCodeMessage,
  methods,
  selectedMethodId,
  useNewCard,
  useCash,
  useZelle,
  busy,
  clientSecret,
  chargeId,
  onTipMode,
  onCustomTip,
  onReferralMode,
  onReferralCustom,
  onReferralCodeChange,
  onApplyReferralCode,
  onSelectMethod,
  onUseNewCard,
  onUseCash,
  onUseZelle,
  onBack,
  onPay,
  onPaid,
  onError,
  onBusy,
  paymentNotice,
  paymentBlocked,
  onCheckPayment,
  surchargeFees,
  policySurchargeNoticeRequired,
  surchargeNoticeConfirmed,
  onSurchargeNoticeConfirmed,
  surchargeQuoteMessage,
  onCardSaved,
}: {
  kind: ChargeKind;
  context: CollectContext;
  lineItems: ChargeLineItem[];
  subtotal: number;
  tipMode: TipMode | null;
  customTip: string;
  tipAmount: number;
  total: number;
  referralQuote: ReturnType<typeof quoteReferralApplication>;
  referralMode: ReferralApplyMode;
  referralCustom: string;
  referralCode: string;
  referralCodeStatus: "idle" | "applied" | "invalid";
  referralCodeMessage: string | null;
  methods: PaymentMethodRecord[];
  selectedMethodId: string | null;
  useNewCard: boolean;
  useCash: boolean;
  useZelle: boolean;
  busy: boolean;
  clientSecret: string | null;
  chargeId: string | null;
  onTipMode: (value: TipMode | null) => void;
  onCustomTip: (value: string) => void;
  onReferralMode: (value: ReferralApplyMode) => void;
  onReferralCustom: (value: string) => void;
  onReferralCodeChange: (value: string) => void;
  onApplyReferralCode: () => void;
  onSelectMethod: (id: string) => void;
  onUseNewCard: () => void;
  onUseCash: () => void;
  onUseZelle: () => void;
  onBack: () => void;
  onPay: () => Promise<string | null | void>;
  onPaid: () => void;
  onError: (message: string | null) => void;
  onBusy: (value: boolean) => void;
  paymentNotice?: string | null;
  paymentBlocked?: boolean;
  onCheckPayment?: () => void;
  surchargeFees?: Record<string, number>;
  policySurchargeNoticeRequired?: boolean;
  surchargeNoticeConfirmed?: boolean;
  onSurchargeNoticeConfirmed?: (value: boolean) => void;
  surchargeQuoteMessage?: string | null;
  onCardSaved?: (method: PaymentMethodRecord) => void;
}) {
  const stripePromise = useMemo(
    () => stripePromiseFor(context.stripePublishableKey),
    [context.stripePublishableKey],
  );
  const [setup, setSetup] = useState<{ clientSecret: string; publishableKey: string } | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const newCardRequiresSetup = Boolean(context.activeSurchargeBasisPoints && kind === "service");
  useEffect(() => { if (!useNewCard) setSetup(null); }, [useNewCard]);
  const pets = context.visit?.pets;
  const fallbackPetName = kind === "service" && !context.visit
    ? context.appointment.petName
    : undefined;
  const headingPetName = pets?.length === 1 ? pets[0].petName : fallbackPetName;

  return (
    <section className="customer-checkout font-sans text-[#211D26]">
      <p className="font-sans text-xs font-semibold uppercase tracking-[0.12em] text-[#514659]">
        K9 Atelier · Checkout
      </p>
      <h2 className="font-sans mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[clamp(1.125rem,0.875rem+1vw,1.5rem)] text-ink">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {context.visit?.customerName || context.appointment.customerName || context.appointment.customerEmail || "Guest"}
        </span>
        {headingPetName ? <span className="min-w-0 text-base font-semibold text-[#514659] [overflow-wrap:anywhere]">{headingPetName}</span> : null}
      </h2>
      {context.visit?.blockedMessage ? <p className="font-sans mt-3 text-sm text-red-800">{context.visit.blockedMessage}</p> : null}
      <CustomerBillItems lineItems={lineItems} pets={pets}
        fallbackPetName={fallbackPetName} hidePetName={Boolean(headingPetName)} />
      {kind === "no_show" ? <p className="font-sans mt-4 flex justify-between text-sm text-[#514659]">
        <span>Subtotal</span><span>{formatChargeMoney(subtotal)}</span>
      </p> : null}

      {kind === "no_show" ? (
        <>
          <p className="font-body mt-8 text-sm text-taupe">
            This is the confirmed no-show fee. It is not changed by a tip or referral credit.
          </p>
          <p className="font-display mt-6 text-4xl text-ink">{formatChargeMoney(total)}</p>
        </>
      ) : (
      <>
      <p className="font-sans mt-5 flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-[#211D26] sm:text-base">
        <span>Would you like to leave a tip?</span>
        <span className="tabular-nums">{formatChargeMoney(tipAmount)}</span>
      </p>
      <p className="font-body mt-1 text-sm text-taupe">
        Tip percentages are based on grooming services and add-ons.
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {TIP_PERCENTS.map((percent) => (
          <button
            key={percent}
            aria-pressed={tipMode === percent}
            type="button"
            onClick={() => onTipMode(percent)}
            className={`min-h-[44px] rounded-lg py-2 text-base font-semibold ${
              tipMode === percent
                ? "bg-[#4C3758] text-white"
                : "border border-[#8C7D95] bg-white text-[#211D26]"
            }`}
          >
            {percent}%
          </button>
        ))}
        <button
          type="button"
          aria-pressed={tipMode === "custom"}
          onClick={() => onTipMode("custom")}
          className={`min-h-[44px] rounded-lg py-2 text-sm ${
            tipMode === "custom"
              ? "bg-[#4C3758] text-white"
              : "border border-[#8C7D95] bg-white text-[#211D26]"
          }`}
        >
          Custom
        </button>
      </div>
      {tipMode === "custom" ? (
        <input
          type="number"
          min="0"
          step="0.01"
          aria-label="Gratuity amount"
          value={customTip}
          onChange={(event) => onCustomTip(event.target.value)}
          className="mt-3 w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm"
          placeholder="0"
        />
      ) : null}


      <details className="mt-4">
        <summary className="flex min-h-[44px] w-fit cursor-pointer list-none items-center text-xs text-[#625B67] underline underline-offset-2 [&::-webkit-details-marker]:hidden">
          Discounts and referral
        </summary>
      {referralQuote.discountCents > 0 ? <p className="mt-2 flex justify-between text-sm"><span>First-visit discount</span><span>-{formatChargeMoney(centsToDollars(referralQuote.discountCents))}</span></p> : null}
      {referralQuote.creditCents > 0 ? <p className="mt-2 flex justify-between text-sm"><span>Referral credit</span><span>-{formatChargeMoney(centsToDollars(referralQuote.creditCents))}</span></p> : null}

      {shouldShowCollectReferralCode(context.referral) ? (
        <>
          <p className="font-sans mt-5 text-xs font-semibold uppercase tracking-[0.12em] text-[#514659]">
            Referral code
          </p>
          <label className="font-sans mt-2 block text-sm text-ink" htmlFor="collect-referral-code">
            Have a friend&apos;s referral code?
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="collect-referral-code"
              type="text"
              autoComplete="off"
              value={referralCode}
              disabled={busy || referralCodeStatus === "applied"}
              onChange={(event) => onReferralCodeChange(event.target.value)}
              onBlur={() => {
                if (referralCode.trim() && referralCodeStatus !== "applied") {
                  onApplyReferralCode();
                }
              }}
              className="w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm uppercase tracking-[0.08em] text-ink disabled:opacity-70"
              placeholder="PRINCE-PENNY-S"
            />
            <button
              type="button"
              disabled={busy || !referralCode.trim() || referralCodeStatus === "applied"}
              onClick={onApplyReferralCode}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-sm border border-champagne px-4 text-[10px] font-medium uppercase tracking-[0.14em] text-ink disabled:opacity-50"
            >
              {referralCodeStatus === "applied" ? "Applied" : "Apply code"}
            </button>
          </div>
          {referralCodeMessage ? (
            <p
              className={`font-sans mt-2 text-sm ${
                referralCodeStatus === "invalid" ? "text-red-800" : "text-ink"
              }`}
            >
              {referralCodeMessage}
            </p>
          ) : null}
        </>
      ) : null}

      <p className="font-sans mt-5 text-xs font-semibold uppercase tracking-[0.12em] text-[#514659]">
        Available referral credit
      </p>
      <p className="font-sans mt-2 text-sm text-ink">
        You have {formatChargeMoney(centsToDollars(referralQuote.availableCreditCents))} in
        referral credit.
      </p>
      {context.referral?.applyNewClientDiscount ? (
        <p className="font-sans mt-2 text-sm text-[#514659]">
          First-visit 10% is applied to eligible services. Referral credit cannot
          be combined with that discount.
        </p>
      ) : context.referral?.canUseCredit ? (
        <div className="mt-3 space-y-2">
          {(
            [
              ["none", "Do not apply referral credit"],
              ["full", "Apply full available balance"],
              ["custom", "Apply a custom amount"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className="flex items-center gap-3 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 text-sm"
            >
              <input
                type="radio"
                name="referral-credit"
                checked={referralMode === value}
                onChange={() => onReferralMode(value)}
              />
              {label}
            </label>
          ))}
          {referralMode === "custom" ? (
            <input
              type="number"
              min="0"
              step="0.01"
              value={referralCustom}
              onChange={(event) => onReferralCustom(event.target.value)}
              className="w-full rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm"
              placeholder="Enter amount"
            />
          ) : null}
        </div>
      ) : (
        <p className="font-sans mt-2 text-sm text-[#514659]">
          No referral credit is available for this bill.
        </p>
      )}

      </details>
      </>
      )}

      <p className="font-sans mt-5 text-xs font-semibold uppercase tracking-[0.12em] text-[#514659]">
        Payment
      </p>
      {paymentNotice ? (
        <p className="font-body mt-3 text-sm text-ink">{paymentNotice}</p>
      ) : null}
      {onCheckPayment ? (
        <button
          type="button"
          disabled={busy}
          onClick={onCheckPayment}
          className="font-body mt-3 text-sm text-ink underline"
        >
          Check payment status
        </button>
      ) : null}
      <div role="group" aria-label="Payment method" className="mt-3 space-y-2">
        <label className="flex items-center gap-3 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 text-sm">
          <input type="radio" name="collect-card" checked={useCash} onChange={onUseCash} />
          Cash
        </label>
        <label className="flex items-center gap-3 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 text-sm">
          <input type="radio" name="collect-card" checked={useZelle} onChange={onUseZelle} />
          Zelle
        </label>
        {methods.map((method) => (
          <label
            key={method.id}
            className="flex items-center gap-3 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 text-sm"
          >
            <input
              type="radio"
              name="collect-card"
              checked={
                !useNewCard && !useCash && !useZelle && selectedMethodId === method.id
              }
              onChange={() => onSelectMethod(method.id)}
            />
            <span className="min-w-0">{formatPaymentMethodLabel(method)}</span>
            {(((surchargeFees?.[method.id] ?? 0) > 0) || (kind === "service" && (context.previewSurchargeBasisPoints ?? 0) > 0 && method.funding === "credit")) ? (
              <span className="ml-auto shrink-0 max-w-[50%] text-right">Credit Card Surcharge Applies</span>
            ) : null}
          </label>
        ))}
        {kind === "no_show" ? null : (
        <label className="flex items-center gap-3 rounded-2xl border border-lavender/40 bg-cream px-4 py-3 text-sm">
          <input
            type="radio"
            name="collect-card"
            checked={useNewCard}
            onChange={onUseNewCard}
          />
          Use a different card
        </label>
        )}
      </div>

      {useZelle ? (
        <section aria-label="Zelle transfer instructions" className="mt-4 rounded-xl border border-[#8C7D95] bg-white p-4">
          <h3 className="text-base font-semibold">Pay with Zelle</h3>
          <p className="mt-2 text-sm leading-relaxed">Scan this code with your bank’s app to send {formatChargeMoney(total)}.</p>
          <a href="/images/payments/zelle.png" target="_blank" rel="noopener noreferrer" aria-label="Open full-size Zelle payment code">
            <img src="/images/payments/zelle.png" alt="Zelle payment code for JIAHUI ZUO, (561) 801-4742" width={389} height={426} className="mx-auto mt-3 h-auto w-full max-w-[320px] rounded-lg" />
          </a>
          <p className="mt-3 text-sm font-semibold">Recipient: JIAHUI ZUO · (561) 801-4742</p>
          <p className="mt-2 text-sm leading-relaxed">Tap the image to enlarge. Complete the transfer in your bank’s app.</p>
          <p className="mt-3 rounded-lg bg-[#F3EEF6] p-3 text-sm font-medium leading-relaxed">Staff: confirm the transfer has arrived before recording this payment. This page does not send or verify Zelle transfers.</p>
        </section>
      ) : null}

      <div className="relative z-10 -mx-5 mt-5 border-t border-[#D3CAD9] bg-white px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_16px_rgba(33,29,38,0.06)] sm:sticky sm:bottom-0">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span className="text-sm font-medium">Total to pay</span><strong className="text-[clamp(1.125rem,0.875rem+1vw,1.5rem)] tabular-nums">{formatChargeMoney(total)}</strong></div>
      {policySurchargeNoticeRequired ? <label className="flex gap-2 mb-3 text-sm"><input type="checkbox" checked={Boolean(surchargeNoticeConfirmed)} onChange={e => onSurchargeNoticeConfirmed?.(e.target.checked)} /> I have disclosed this exact total and offered another payment method before collection.</label> : null}
      {surchargeQuoteMessage ? <p role="status" className="text-sm mb-2">{surchargeQuoteMessage}</p> : null}
      {useNewCard && newCardRequiresSetup ? (
        <div className="mt-4">
          <p className="mb-3 text-sm">Save and verify the card to see the final total, including any credit card surcharge, before paying.</p>
          {setup ? <Elements stripe={stripePromiseFor(setup.publishableKey)} options={{ clientSecret: setup.clientSecret, appearance: { theme: "stripe" } }}>
            <AddCardForm clientSecret={setup.clientSecret} submitLabel="Save card and review total" saveSetupIntent={id => saveStaffPaymentSetupIntent(context.appointment.customerId, id)}
              onSaved={method => { setSetup(null); onCardSaved?.(method); }} onCancel={() => setSetup(null)} />
          </Elements> : <button type="button" disabled={settingUp || busy} className="min-h-[48px] w-full rounded-xl bg-[#4C3758] px-6 py-3 text-base font-semibold text-white disabled:opacity-50"
            onClick={async () => {
              setSettingUp(true); onError(null);
              try { setSetup(await createStaffPaymentSetupIntent(context.appointment.customerId)); }
              catch { onError("Could not prepare this card. Please try again."); }
              finally { setSettingUp(false); }
            }}>{settingUp ? "Preparing…" : "Save a different card"}</button>}
        </div>
      ) : useNewCard ? (
        <div className="mt-4">
          {clientSecret && chargeId ? (
            <Elements
              stripe={stripePromise}
              options={{ clientSecret, appearance: { theme: "stripe" } }}
            >
              <ConfirmNewCard
                chargeId={chargeId}
                onPaid={onPaid}
                onError={onError}
                onBusy={onBusy}
              />
            </Elements>
          ) : (
            <button
              type="button"
              disabled={busy || Boolean(context.visit?.blockedMessage)}
              onClick={() => void onPay()}
              className="min-h-[48px] w-full rounded-xl bg-[#4C3758] px-6 py-3 text-base font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Preparing…" : "Continue with new card"}
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={
            busy ||
            Boolean(paymentBlocked) || (Boolean(policySurchargeNoticeRequired) && !surchargeNoticeConfirmed) ||
            Boolean(context.visit?.blockedMessage) ||
            (!useCash && !useZelle && !selectedMethodId)
          }
          onClick={() => void onPay()}
          className="min-h-[48px] w-full rounded-xl bg-[#4C3758] px-6 py-3 text-base font-semibold text-white disabled:opacity-50"
        >
          {busy
            ? useCash || useZelle
              ? "Recording…"
              : "Charging…"
            : useZelle
              ? `Record ${formatChargeMoney(total)} Zelle`
              : useCash
                ? `Pay ${formatChargeMoney(total)} in cash`
                : `Pay ${formatChargeMoney(total)}`}
        </button>
      )}

      <button
        type="button"
        onClick={onBack}
        className="font-sans mt-3 w-full text-sm text-[#514659] underline"
      >
        Back to review
      </button>
      </div>
    </section>
  );
}

function ConfirmNewCard({
  chargeId,
  onPaid,
  onError,
  onBusy,
}: {
  chargeId: string | null;
  onPaid: () => void;
  onError: (message: string | null) => void;
  onBusy: (value: boolean) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);

  async function handlePay() {
    if (!stripe || !elements || !chargeId) return;
    setSubmitting(true);
    onBusy(true);
    onError(null);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        reportStripeCheckoutError(submitError);
        onError(
          submitError.message
            ? customerFacingStripeMessage(submitError)
            : "Please complete the card details.",
        );
        return;
      }
      const result = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: {
          return_url: `${window.location.origin}/admin/appointments`,
        },
      });
      if (result.error) {
        reportStripeCheckoutError(result.error);
        onError(customerFacingStripeMessage(result.error));
        return;
      }
      const paymentIntent = result.paymentIntent;
      if (!paymentIntent?.id || paymentIntent.status !== "succeeded") {
        onError("This card could not be charged.");
        return;
      }
      const response = await fetch(`/api/admin/charges/${chargeId}/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentIntentId: paymentIntent.id }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        onError(body.error ?? "Payment succeeded but could not be recorded.");
        return;
      }
      onPaid();
    } catch {
      onError("This card could not be charged.");
    } finally {
      setSubmitting(false);
      onBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <PaymentElement
        options={{
          wallets: manualCardWallets,
        }}
      />
      <button
        type="button"
        disabled={submitting || !stripe}
        onClick={() => void handlePay()}
        className="w-full rounded-sm bg-gold px-6 py-4 text-[11px] font-medium uppercase tracking-[0.16em] text-white disabled:opacity-50"
      >
        {submitting ? "Charging…" : "Pay now"}
      </button>
    </div>
  );
}
