import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/pets/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { POLICY_SURCHARGE_TERMS, POLICY_SURCHARGE_TERMS_VERSION, POLICY_SURCHARGE_MAX_BPS } from "@/lib/charges/policy-surcharge-terms";
const noStore = { "Cache-Control": "private, no-store" };
export async function GET() {
  const user = await requireAuthenticatedUser();
  if (!user || user.is_anonymous) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data, error } = await createAdminClient().from("policy_card_surcharge_consents")
    .select("payment_method_id").eq("customer_id", user.id).eq("policy_version", POLICY_SURCHARGE_TERMS_VERSION).is("revoked_at", null);
  if (error) return NextResponse.json({ error: "Could not load authorization." }, { status: 503 });
  return NextResponse.json({ authorized: [...new Set((data ?? []).map(row => row.payment_method_id))] }, { headers: noStore });
}
export async function POST(request: Request) {
  const user = await requireAuthenticatedUser();
  if (!user || user.is_anonymous) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = await request.json();
    if (body.version !== POLICY_SURCHARGE_TERMS_VERSION || typeof body.paymentMethodId !== "string" ||
        (body.agreed !== true && body.agreed !== false)) {
      return NextResponse.json({ error: "Review the current payment terms first." }, { status: 409 });
    }
    const admin = createAdminClient();
    const { data: method, error: lookupError } = await admin.from("payment_methods")
      .select("id,stripe_payment_method_id,brand").eq("customer_id", user.id).eq("id", body.paymentMethodId).maybeSingle();
    if (lookupError || !method) return NextResponse.json({ error: "Card not found." }, { status: 404 });
    if (!body.agreed) {
      const { error } = await admin.from("policy_card_surcharge_consents").update({ revoked_at: new Date().toISOString() })
        .eq("customer_id", user.id).eq("payment_method_id", method.id).is("revoked_at", null);
      if (error) throw error;
    } else {
      const { error } = await admin.from("policy_card_surcharge_consents").insert({
        customer_id: user.id, payment_method_id: method.id, stripe_payment_method_id: method.stripe_payment_method_id,
        card_brand: method.brand, policy_version: POLICY_SURCHARGE_TERMS_VERSION, terms_text: POLICY_SURCHARGE_TERMS,
        max_basis_points: POLICY_SURCHARGE_MAX_BPS,
      });
      if (error) throw error;
    }
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Could not save your authorization. Please try again." }, { status: 503 });
  }
}
