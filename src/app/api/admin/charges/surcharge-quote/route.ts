import { previewNoShowFee } from "@/lib/policy-fees/no-show-charge";
import { quotePolicySurcharge } from "@/lib/policy-fees/surcharge";
import { NextResponse } from "next/server";
import { getStaffSession } from "@/lib/staff/auth";
import { fetchAppointmentAdminRecord } from "@/lib/email/appointment-context";
import { sanitizeLineItems } from "@/lib/charges/line-items";
import { isReservedFee } from "@/lib/charges/credit-card-fee";
import { readActiveSurchargeRate } from "@/lib/charges/surcharge-settings";
import { verifiedCardSurcharge } from "@/lib/charges/stripe-surcharge";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { getOrCreateStripeCustomerId } from "@/lib/payments/service";
import { getCollectReferralState, buildCollectQuote } from "@/lib/referrals/service";

export async function POST(request: Request) {
  const session = await getStaffSession();
  if ("error" in session) return NextResponse.json({ error: "Access denied." }, { status: 403 });
  try {
    const body = await request.json();
    const items = sanitizeLineItems(body.lineItems)?.filter(item => !isReservedFee(item));
    if (!items?.length) return NextResponse.json({ error: "Invalid bill." }, { status: 400 });
    const appointment = await fetchAppointmentAdminRecord(body.appointmentId);
    if (!appointment) return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
    if (body.kind === "no_show") {
      const preview = await previewNoShowFee(body.appointmentId);
      if ("error" in preview) throw new Error("No-show fee unavailable");
      const dueCents = Math.round(preview.charged * 100);
      const { data: methods, error } = await createAdminClient().from("payment_methods").select("id").eq("customer_id", appointment.customerId);
      if (error) throw error;
      const fees: Record<string, number> = {};
      for (const method of methods ?? []) fees[method.id] = (await quotePolicySurcharge({ customerId: appointment.customerId,
        paymentMethodId: method.id, principalCents: dueCents })).surchargeCents;
      return NextResponse.json({ fees, dueCents }, { headers: { "Cache-Control": "no-store" } });
    }
    const tip = Math.round(Number(body.tipAmount) * 100) / 100;
    if (!Number.isFinite(tip) || tip < 0 || tip > 2000) return NextResponse.json({ error: "Invalid tip." }, { status: 400 });
    const state = await getCollectReferralState({ customerId: appointment.customerId,
      appointmentId: body.appointmentId, appointmentDate: appointment.appointmentDate,
      addressStreet: appointment.addressStreet, addressZip: appointment.addressZip, kind: "service" });
    const quote = buildCollectQuote({ lineItems: items, tipAmount: tip, availableCreditCents: state.availableCreditCents,
      mode: body.referralMode ?? "none", customDollars: body.referralCustomDollars,
      applyNewClientDiscount: state.applyNewClientDiscount });
    const rate = await readActiveSurchargeRate();
    const admin = createAdminClient();
    const { data: methods, error } = await admin.from("payment_methods").select("id,stripe_payment_method_id").eq("customer_id", appointment.customerId);
    if (error) throw error;
    const fees: Record<string, number> = {};
    if (rate && quote.dueCents >= 50) {
      const stripe = getStripe();
      const customerId = await getOrCreateStripeCustomerId(appointment.customerId, appointment.customerEmail);
      if (!stripe || !customerId) throw new Error("Stripe unavailable");
      for (const method of methods ?? []) {
        const fee = await verifiedCardSurcharge({ stripe, customerId, paymentMethodId: method.stripe_payment_method_id,
          dueCents: quote.dueCents, rate });
        fees[method.id] = Math.round((fee?.amount ?? 0) * 100);
      }
    } else for (const method of methods ?? []) fees[method.id] = 0;
    return NextResponse.json({ fees, dueCents: quote.dueCents }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not verify card eligibility. Please retry." }, { status: 409 });
  }
}
