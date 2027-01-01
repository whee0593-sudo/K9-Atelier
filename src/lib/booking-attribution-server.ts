import "server-only";
import type { AdminAppointmentRecord, AppointmentRecord } from "@/lib/appointments/types";
import { classifyAttribution, parseBookingAttribution, type AdminBookingAttribution, type CustomerKind } from "@/lib/booking-attribution";
import { createAdminClient } from "@/lib/supabase/admin";

export async function recordBookingAttribution(
  request: Request,
  body: unknown,
  appointment: AppointmentRecord,
  grouped = false,
): Promise<void> {
  // Attribution is optional and must never reject, undo or slow a real booking
  // indefinitely. Existing booking success semantics are unchanged.
  if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") return;
  try {
    if (!body || typeof body !== "object" || appointment.staffCreated) return;
    const tracking = parseBookingAttribution((body as Record<string, unknown>).bookingAttribution);
    const createdAt = Date.parse(appointment.createdAt);
    if (!tracking || !Number.isFinite(createdAt) || Date.now() - createdAt > 15 * 60 * 1000 ||
      tracking.capturedAt > createdAt + 5 * 60 * 1000) return;
    const admin = createAdminClient();
    const signal = AbortSignal.timeout(2500);
    const priorQuery = admin.from("appointments").select("id")
      .eq("customer_id", appointment.customerId).eq("status", "confirmed")
      .lt("created_at", appointment.createdAt);
    const prior = await (appointment.visitId
      ? priorQuery.or("visit_id.is.null,visit_id.neq." + appointment.visitId)
      : priorQuery).limit(1).abortSignal(signal);
    const customerKind: CustomerKind = prior.error ? "unknown" : prior.data?.length ? "returning" : "first_recorded";
    let appointmentIds = [appointment.id];
    if (grouped && appointment.visitId) {
      const group = await admin.from("appointments").select("id")
        .eq("visit_id", appointment.visitId).eq("customer_id", appointment.customerId)
        .eq("staff_created", false).abortSignal(signal);
      if (group.error) return;
      appointmentIds = [...new Set([appointment.id, ...(group.data ?? []).map(row => row.id as string)])];
    }
    const channel = classifyAttribution(tracking);
    const result = await admin.from("booking_attribution").upsert(
      appointmentIds.map(appointmentId => ({
        appointment_id: appointmentId,
        submission_id: appointment.id,
        channel,
        source: tracking.source,
        medium: tracking.medium,
        campaign: tracking.campaign,
        content: tracking.content,
        term: tracking.term,
        referrer_host: tracking.referrerHost,
        google_click_id_kind: tracking.clickIdKind,
        customer_kind: customerKind,
        captured_at: new Date(tracking.capturedAt).toISOString(),
      })),
      { onConflict: "appointment_id", ignoreDuplicates: true },
    ).abortSignal(signal);
    if (result.error) console.warn("Optional booking attribution write unavailable");
  } catch { console.warn("Optional booking attribution write unavailable"); }
}

/** Call ONLY after staff authorization + the appointment selection succeeds. */
export async function attachAdminBookingAttribution(
  appointments: AdminAppointmentRecord[],
): Promise<AdminAppointmentRecord[]> {
  if (!appointments.length) return appointments;
  try {
    const admin = createAdminClient();
    const result = await admin.from("booking_attribution")
      .select("appointment_id,channel,source,medium,campaign,content,term,customer_kind")
      .in("appointment_id", appointments.map(a => a.id)).abortSignal(AbortSignal.timeout(2500));
    if (result.error) return appointments;
    const rows = new Map((result.data ?? []).map(row => [row.appointment_id, {
      channel: row.channel,
      source: row.source,
      medium: row.medium,
      campaign: row.campaign,
      content: row.content,
      term: row.term,
      customerKind: row.customer_kind,
    } as AdminBookingAttribution]));
    return appointments.map(appointment => ({ ...appointment, bookingAttribution: rows.get(appointment.id) ?? null }));
  } catch { return appointments; }
}
