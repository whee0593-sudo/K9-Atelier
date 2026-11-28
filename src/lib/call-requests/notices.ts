import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/resend";
import { MERCHANT_NOTIFY_EMAIL, readMerchantFromAddress } from "@/lib/communications/merchant-config";
import { isCommunicationAccepted } from "@/lib/communications/result";
import { getStripe } from "@/lib/stripe/server";
import { CallRequestError, verifiedCallCard } from "./core";

export async function sendCallRequestNotice(id: string) {
  if (process.env.CALL_REQUEST_NOTICES_ENABLED !== "true") return;
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("call_requests")
    .select("id,name,phone,notice_sent_at,linked_customer_id,stripe_customer_id,stripe_setup_intent_id,stripe_payment_method_id")
    .eq("id", id).in("status", ["requested", "contacted"]).not("requested_at", "is", null).maybeSingle();
  if (error || !row || row.notice_sent_at || !row.stripe_setup_intent_id || !row.stripe_payment_method_id) return;
  const sender = readMerchantFromAddress();
  if (!sender.ok) return;
  const stripe = getStripe();
  if (!stripe) return;
  try {
    const setup = await stripe.setupIntents.retrieve(row.stripe_setup_intent_id);
    const method = await stripe.paymentMethods.retrieve(row.stripe_payment_method_id);
    verifiedCallCard(row, setup, method);
  } catch (error) {
    if (!(error instanceof CallRequestError)) console.error("Callback card verification unavailable for email delivery");
    return;
  }
  const profileStatus = row.linked_customer_id
    ? "The card is linked to the customer profile."
    : "The card is saved for this request. In Admin → Call Requests, confirm the customer's account email during the callback, then link the card to their profile.";
  const result = await sendEmail({
    to: MERCHANT_NOTIFY_EMAIL, from: sender.from, subject: "New K9 Atelier callback request",
    text: `Name: ${row.name}\nPhone: ${row.phone}\n\nCard saved securely with Stripe. No charge today.\n${profileStatus}\nCall the customer to arrange an appointment.`,
    communication: { notificationType: "merchant_call_request_received", audience: "staff", idempotencyKey: `call-request:${id}:received:email` },
  });
  if (isCommunicationAccepted(result)) {
    const { error: updateError } = await admin.from("call_requests").update({ notice_sent_at: new Date().toISOString() }).eq("id", id);
    if (updateError) throw new Error("call_notice_receipt_write_failed");
  }
}

export async function replayCallRequestNotices() {
  const { data, error } = await createAdminClient().from("call_requests").select("id").in("status", ["requested", "contacted"]).is("notice_sent_at", null).order("requested_at").limit(50);
  if (error) throw new Error("call_notice_queue_failed");
  for (const row of data ?? []) await sendCallRequestNotice(row.id);
  return { checked: data?.length ?? 0 };
}
