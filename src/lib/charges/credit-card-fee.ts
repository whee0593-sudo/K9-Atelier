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
  dueCents: number;
  tipCents: number;
  approvedBasisPoints: number | null;
  rateBasisPoints?: number;
  surcharge?: { status?: string; maximum_amount?: number } | null;
}) {
  const { kind, funding, dueCents, tipCents, approvedBasisPoints, surcharge } = input;
  if (kind !== "service" || surcharge?.status !== "available" ||
      !Number.isSafeInteger(dueCents) || !Number.isSafeInteger(tipCents) || tipCents < 0) return null;
  const fee = quoteCreditCardFee(funding, dueCents - tipCents, approvedBasisPoints, input.rateBasisPoints);
  const cap = surcharge.maximum_amount;
  return fee && typeof cap === "number" && Number.isSafeInteger(cap) &&
    Math.round(fee.amount * 100) <= cap ? fee : null;
}

export function isReservedFee(item: ChargeLineItem) {
  return item.id === feeId || item.catalogId === feeId ||
    [feeLabel.toLowerCase(), "credit card processing fee"].includes(item.label.trim().replace(/\s+/g, " ").toLowerCase());
}
