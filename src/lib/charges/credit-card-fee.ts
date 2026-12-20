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
): ChargeLineItem | null {
  const rate = business.booking.creditCardFee.basisPoints;
  if (funding !== "credit" || !Number.isSafeInteger(eligibleCents) || eligibleCents <= 0 ||
      approvedBasisPoints === null || !Number.isInteger(approvedBasisPoints) ||
      approvedBasisPoints < rate || rate > 300) return null;
  const cents = Math.floor(eligibleCents * rate / 10000);
  return cents > 0 ? {
    id: feeId, catalogId: feeId, label: feeLabel, amount: cents / 100,
    referralCategory: "other_ineligible",
  } : null;
}
