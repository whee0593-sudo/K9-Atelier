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
