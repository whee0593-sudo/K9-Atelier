import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { business } from "@/lib/business";

export async function readSurchargeRate(): Promise<number> {
  try {
    const { data, error } = await createAdminClient()
      .from("credit_card_surcharge_settings").select("rate_basis_points").eq("id", 1).single();
    const rate = data?.rate_basis_points;
    if (!error && Number.isInteger(rate) && rate >= 0 && rate <= 300) return rate;
  } catch {
    // The simulated checkout must remain available without production credentials.
  }
  return business.booking.creditCardFee.basisPoints;
}

export async function saveSurchargeRate(rate: number) {
  if (!Number.isInteger(rate) || rate < 0 || rate > 300) throw new Error("Invalid surcharge rate.");
  const { error } = await createAdminClient().from("credit_card_surcharge_settings")
    .upsert({ id: 1, rate_basis_points: rate, updated_at: new Date().toISOString() });
  if (error) throw new Error("Could not save the surcharge rate.");
}

/** Activation requires documented acceptance cost and successful Stripe sandbox verification.
 * The owner can change the configured rate without a deployment; the independently verified
 * cap and readiness gate are deliberately not editable by checkout or public clients. */
export async function readActiveSurchargeRate(): Promise<number> {
  if (process.env.STRIPE_SURCHARGE_LIVE_READY !== "true") return 0;
  const cap = Number(process.env.STRIPE_SURCHARGE_VERIFIED_CAP_BPS);
  if (!Number.isInteger(cap) || cap <= 0 || cap > 300) return 0;
  try {
    const { data, error } = await createAdminClient()
      .from("credit_card_surcharge_settings").select("rate_basis_points").eq("id", 1).single();
    const rate = data?.rate_basis_points;
    return !error && Number.isInteger(rate) && rate > 0 && rate <= cap ? rate : 0;
  } catch { return 0; }
}

/** Off-session policy fees require separate confirmation that this collection
 * model and its advance disclosures are permitted (in addition to live readiness). */
export async function readActivePolicySurchargeRate(): Promise<number> {
  return process.env.STRIPE_POLICY_SURCHARGE_READY === "true" ? readActiveSurchargeRate() : 0;
}
