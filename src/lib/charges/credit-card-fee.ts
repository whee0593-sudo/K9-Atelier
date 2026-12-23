import { business } from "../business";
import type { PaymentMethodRecord } from "../payments/types";
import type { ChargeLineItem } from "./types";

export const feeId = "credit-card-processing-fee";
export const feeLabel = business.booking.creditCardFee.label;

// Quote only. A verified acquirer limit is required before quoting any fee.
export function quoteCreditCardFee(
  funding: PaymentMethodRecord["funding"],
  eligibleCents: number,
  approvedBasisPoints: number | null,
  rate = business.booking.creditCardFee.basisPoints,
): ChargeLineItem | null {
  if (funding !== "credit" || !Number.isSafeInteger(eligibleCents) || eligibleCents <= 0 ||
      approvedBasisPoints === null || !Number.isInteger(approvedBasisPoints) ||
      approvedBasisPoints < rate || !Number.isInteger(rate) || rate <= 0 || rate > 300) return null;
  const cents = Math.floor(eligibleCents * rate / 10000);
  return cents > 0 ? {
    id: feeId, catalogId: feeId, label: feeLabel, amount: cents / 100,
    referralCategory: "other_ineligible",
  } : null;
}

export function checkoutFee(input: {
  kind: string;
  funding: PaymentMethodRecord["funding"];
  /** Entire card-payable amount before surcharge, including tip and all fees after discounts. */
  dueCents: number;
  approvedBasisPoints: number | null;
  rateBasisPoints?: number;
  surcharge?: { status?: string; maximum_amount?: number } | null;
}) {
  const { kind, funding, dueCents, approvedBasisPoints, surcharge } = input;
  if (kind !== "service" || surcharge?.status !== "available" ||
      !Number.isSafeInteger(dueCents)) return null;
  const fee = quoteCreditCardFee(funding, dueCents, approvedBasisPoints, input.rateBasisPoints);
  const cap = surcharge.maximum_amount;
  return fee && typeof cap === "number" && Number.isSafeInteger(cap) &&
    Math.round(fee.amount * 100) <= cap ? fee : null;
}

export function isReservedFee(item: ChargeLineItem) {
  const label = item.label.trim().replace(/\s+/g, " ").toLowerCase();
  const petPrefix = item.petName?.trim().replace(/\s+/g, " ").toLowerCase();
  const serviceLabel = petPrefix && label.startsWith(`${petPrefix} — `)
    ? label.slice(petPrefix.length + 3)
    : label;
  return item.id === feeId || item.catalogId === feeId ||
    [feeLabel.toLowerCase(), "credit card processing fee"].includes(serviceLabel);
}

export function storedSurchargeCents(items: ChargeLineItem[]): number {
  return items.filter(item => item.id === feeId || item.catalogId === feeId)
    .reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
}

/** Allocate cumulative gross refunds proportionally, including rounding, without
 * using today's rate. Input/principal and return values are integer cents. */
export function refundSurchargeQuote(total: number, fee: number, alreadyRefunded: number, requestedPrincipal: number | null) {
  if (![total, fee, alreadyRefunded].every(Number.isSafeInteger) || fee < 0 ||
      total <= fee || alreadyRefunded < 0 || alreadyRefunded > total) return null;
  const principal = total - fee;
  const refundedFee = Math.round(alreadyRefunded * fee / total);
  const refundedPrincipal = alreadyRefunded - refundedFee;
  const remainingPrincipal = principal - refundedPrincipal;
  const base = requestedPrincipal === null ? remainingPrincipal : requestedPrincipal;
  if (!Number.isSafeInteger(base) || base <= 0 || base > remainingPrincipal) return null;
  const newRefundedFee = Math.round((refundedPrincipal + base) * fee / principal);
  const surcharge = base === remainingPrincipal ? fee - refundedFee : Math.max(0, newRefundedFee - refundedFee);
  return { remainingPrincipal, principal: base, surcharge, gross: base + surcharge };
}
