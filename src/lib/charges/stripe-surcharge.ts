import "server-only";
import type Stripe from "stripe";
import type { ChargeLineItem } from "./types";
import { checkoutFee } from "./credit-card-fee";

export const SURCHARGE_API_VERSION = "2026-03-25.preview";
type SurchargeDetails = { status?: string; maximum_amount?: number };

export async function verifiedCardSurcharge(input: {
  stripe: Stripe;
  customerId: string;
  paymentMethodId: string;
  dueCents: number;
  tipCents: number;
  rate: number;
}): Promise<ChargeLineItem | null> {
  const { stripe, customerId, paymentMethodId, dueCents, tipCents, rate } = input;
  if (!rate || dueCents < 50) return null;
  const method = await stripe.paymentMethods.retrieve(paymentMethodId);
  const owner = typeof method.customer === "string" ? method.customer : method.customer?.id;
  if (owner !== customerId || method.type !== "card") throw new Error("Card ownership changed.");
  if (method.card?.funding !== "credit") return null;
  // Non-confirming eligibility probe. No customer funds are collected.
  const params = {
    amount: dueCents,
    currency: "usd",
    customer: customerId,
    payment_method: paymentMethodId,
    payment_method_types: ["card"],
    amount_details: { surcharge: { enforce_validation: "enabled" } },
  };
  const intent = await stripe.paymentIntents.create(params as unknown as Stripe.PaymentIntentCreateParams, { apiVersion: SURCHARGE_API_VERSION });
  try {
    const details = (intent as unknown as { amount_details?: { surcharge?: SurchargeDetails } }).amount_details?.surcharge;
    return checkoutFee({ kind: "service", funding: "credit", dueCents, tipCents,
      rateBasisPoints: rate, approvedBasisPoints: rate, surcharge: details });
  } finally {
    await stripe.paymentIntents.cancel(intent.id, {}, { apiVersion: SURCHARGE_API_VERSION });
  }
}
