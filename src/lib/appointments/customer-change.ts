import { allergySnapshotForBooking } from "@/lib/allergies";
import { randomUUID } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAuthenticatedUser } from "@/lib/pets/auth";
import { getStaffSession } from "@/lib/staff/auth";
import { mapAppointmentRowToRecord } from "@/lib/appointments/map";
import type { AppointmentRecord, AppointmentRow } from "@/lib/appointments/types";
import {
  changeFeeAmount,
  changeNoticeBand,
  type AppointmentChangeAction,
} from "@/lib/appointments/change-policy";
import { resolveArrivalForBooking } from "@/lib/appointments/arrival-window";
import {
  assertVisitScheduleAllowed,
  assignArrivalWindow,
  getBaseGeoPoint,
} from "@/lib/appointments/schedule";
import {
  fetchCustomerContact,
  type CustomerContact,
} from "@/lib/email/appointment-context";
import { notifyCustomerAppointmentChange, notifyCustomerAppointmentConfirmed } from "@/lib/email/appointment-mails";
import { formatAppointmentDateLabel } from "@/lib/email/html-templates";
import {
  notifyMerchantRescheduleCompletedFromAppointments,
  notifyMerchantVisitCancelledFromAppointments,
  notifyMerchantVisitPetsChangedFromAppointments,
} from "@/lib/communications/merchant-notices";
import { business } from "@/lib/business";
import { mapPetRowToRecord } from "@/lib/pets/map";
import { PET_SELECT, type PetRow } from "@/lib/pets/types";
import { bookingWeightLbs, liveServiceDurationMinutes } from "@/lib/pets/weight";
import { attachVaccinationSummaries } from "@/lib/vaccinations/service";
import { vaccinationStatusSnapshotForBooking } from "@/lib/vaccinations/booking";
import {
  estimateServiceDurationMinutes,
  getBookableServicesForPet,
} from "@/lib/services";
import { canonicalServiceId, isRetiredSpaService } from "@/lib/service-catalog";
import { spaGoalsForService } from "@/lib/spa-goals";
import { loadBookingAllergySnapshot } from "@/lib/appointments/service";
import { resolveAppointmentDuration } from "@/lib/visits/duration";
import { changeFeeBase, guestBookingStoredAddOnOptions, guestBookingStoredServicePrice } from "@/lib/appointments/stored-service-price";
import { quoteAddedDogServices } from "@/lib/booking/service-selection";
import type { ChangeRecoveryPayload } from "@/lib/policy-fees/change-recovery";
import type { ResumeResult } from "@/lib/policy-fees/change-recovery";
import {
  loadLatestAppliedReschedule,
  loadUnfinishedPolicyChange,
} from "@/lib/policy-fees/db";
import {
  previewCustomerPolicyFee,
  resolvePolicyPaymentMethod,
  settleCustomerPolicyFee,
} from "@/lib/policy-fees/customer-settle";
import { resumeSavedAppointmentChange } from "@/lib/policy-fees/resume-change";
import {
  hasVisitSequence,
  nextVisitSequence,
  scheduleVisitPetChain,
} from "@/lib/visits/visit";
import { compactVisitChildStarts } from "@/lib/visits/compact";
import { getServiceDisplayName } from "@/lib/service-display";
import type { TimePreference } from "@/lib/booking-schedule";

type ChangeRow = AppointmentRow & {
  payment_method_id: string | null;
};

const CHANGE_SELECT = `
  id,
  customer_id,
  pet_id,
  service_id,
  service_name,
  add_on_ids,
  add_on_options,
  address_street,
  address_city,
  address_state,
  address_zip,
  travel_distance_miles,
  travel_fee,
  appointment_date,
  appointment_time,
  scheduled_start,
  time_preference,
  address_lat,
  address_lon,
  timezone,
  estimated_total,
  new_client_deposit,
  vaccination_status_at_booking,
  status,
  confirmed_at,
  customer_confirmed_at,
  staff_created,
  customer_confirm_token_hash,
  customer_confirm_expires_at,
  created_at,
  payment_method_id,
  visit_id,
  visit_sequence,
  service_price,
  estimated_duration_minutes,
  service_started_at,
  service_ended_at,
  visits ( service_started_at, service_ended_at ),
  pets ( name, breed, weight_lbs )
`;

export type ChangeQuote = {
  action: AppointmentChangeAction;
  band: ReturnType<typeof changeNoticeBand>;
  /** Customer-facing visit estimate. This includes priced add-ons and is not the fee base. */
  estimatedTotal: number;
  /** Main service plus the applicable travel fee. Null when the saved amount needs review. */
  feeBase: number | null;
  fee: number;
  needsPriceReview: boolean;
  /** Fixed dollar cap when an admin authorized one. Null when the full fee is charged. */
  collectCap?: number | null;
  waiverAmount?: number;
  hasSavedPaymentMethod?: boolean;
  surchargeCents?: number;
};

export type ChangeVisitContext = {
  lat: number | null;
  lon: number | null;
  zip: string;
  serviceId: string;
  addOnIds: string[];
};

export type ApplyAppointmentChangeInput = {
  appointmentId: string;
  action: AppointmentChangeAction;
  date?: string;
  timePreference?: TimePreference;
  slotStartMinutes?: number;
  petId?: string;
  serviceId?: string;
  addOnIds?: string[];
  addOnOptions?: Record<string, string>;
  spaGoals?: string[];
  removeAppointmentId?: string;
  /** Amount the customer just reviewed. The server still calculates the fee. */
  expectedAmount?: number;
  expectedSurchargeCents?: number;
};

function asChangeRow(row: ChangeRow): AppointmentRecord {
  return mapAppointmentRowToRecord(row);
}

async function loadOwnedAppointmentRecord(
  userId: string,
  appointmentId: string,
): Promise<{ row: ChangeRow } | { error: "server" | "not_found" }> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("appointments")
    .select(CHANGE_SELECT)
    .eq("id", appointmentId)
    .eq("customer_id", userId)
    .maybeSingle();

  if (error) {
    console.error("loadOwnedAppointment failed:", error.message);
    return { error: "server" as const };
  }
  if (!data) return { error: "not_found" as const };
  return { row: data as unknown as ChangeRow };
}

async function loadOwnedAppointment(
  userId: string,
  appointmentId: string,
): Promise<{ row: ChangeRow } | { error: "server" | "not_found" | "conflict" }> {
  const loaded = await loadOwnedAppointmentRecord(userId, appointmentId);
  if ("error" in loaded) return loaded;
  if (loaded.row.status === "cancelled") return { error: "conflict" as const };
  return loaded;
}

async function loadVisitSiblings(
  userId: string,
  row: ChangeRow,
): Promise<{ rows: ChangeRow[] } | { error: "server" }> {
  const admin = createAdminClient();
  if (!row.visit_id) {
    return { rows: [row] };
  }
  const { data, error } = await admin
    .from("appointments")
    .select(CHANGE_SELECT)
    .eq("customer_id", userId)
    .eq("visit_id", row.visit_id)
    .neq("status", "cancelled")
    .order("visit_sequence", { ascending: true });

  if (error) {
    console.error("loadVisitSiblings failed:", error.message);
    return { error: "server" as const };
  }

  const rows = (data ?? []) as unknown as ChangeRow[];
  return { rows: rows.length > 0 ? rows : [row] };
}

async function visitSequences(
  visitId: string,
): Promise<
  | {
      sequences: Array<number | null>;
      starts: number[];
    }
  | { error: "server" }
> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("appointments")
    .select("visit_sequence, scheduled_start")
    .eq("visit_id", visitId);
  if (error) {
    console.error("visitSequences failed:", error.message);
    return { error: "server" };
  }
  const rows = data ?? [];
  return {
    sequences: rows.map((row) =>
      typeof row.visit_sequence === "number" ? row.visit_sequence : null,
    ),
    starts: rows
      .map((row) => row.scheduled_start)
      .filter((value): value is number => typeof value === "number"),
  };
}

function quoteForRows(action: AppointmentChangeAction, rows: ChangeRow[]) {
  const estimatedTotal =
    Math.round(
      rows.reduce((sum, row) => sum + Number(row.estimated_total ?? 0), 0) * 100,
    ) / 100;
  const first = rows[0];
  const band = first
    ? changeNoticeBand(first.appointment_date, first.scheduled_start ?? null)
    : "complimentary";
  if (changeFeeAmount(action, 1, band) === 0) {
    return {
      action,
      band,
      estimatedTotal,
      feeBase: 0,
      fee: 0,
      needsPriceReview: false,
    } satisfies ChangeQuote;
  }
  const base = changeFeeBase(action, rows);
  if (!base.ok) {
    return {
      action,
      band,
      estimatedTotal,
      feeBase: null,
      fee: 0,
      needsPriceReview: true,
    } satisfies ChangeQuote;
  }
  return {
    action,
    band,
    estimatedTotal,
    feeBase: base.amount,
    fee: changeFeeAmount(action, base.amount, band),
    needsPriceReview: false,
  } satisfies ChangeQuote;
}

export async function quoteAppointmentChange(
  appointmentId: string,
  action: AppointmentChangeAction,
  removeAppointmentId?: string,
  rescheduleTo?: { date: string; slotStartMinutes: number },
): Promise<
  | {
      quote: ChangeQuote;
      appointments: AppointmentRecord[];
      visit: ChangeVisitContext;
    }
  | { error: "unauthenticated" | "not_found" | "conflict" | "server" }
> {
  const user = await requireAuthenticatedUser();
  if (!user) return { error: "unauthenticated" };

  const loaded = await loadOwnedAppointment(user.id, appointmentId);
  if ("error" in loaded) return loaded;

  const siblings = await loadVisitSiblings(user.id, loaded.row);
  if ("error" in siblings) return siblings;

  const targetRows =
    action === "remove_dog"
      ? siblings.rows.filter(
          (row) => row.id === (removeAppointmentId ?? appointmentId),
        )
      : action === "add_dog"
        ? siblings.rows
        : siblings.rows;

  if (targetRows.length === 0) return { error: "not_found" };

  const baseQuote = quoteForRows(action, action === "add_dog" ? [] : targetRows);
  let quote: ChangeQuote = baseQuote;
  if (action !== "add_dog" && !baseQuote.needsPriceReview) {
    try {
      const preview = await previewCustomerPolicyFee({
        action,
        rows: targetRows.map((row) => ({
          ...row,
          scheduled_start: row.scheduled_start ?? null,
        })),
        visitId: loaded.row.visit_id ?? null,
        customerId: user.id,
        rescheduleTo,
      });
      quote = {
        ...baseQuote,
        fee: preview.fee,
        surchargeCents: "surchargeCents" in preview ? preview.surchargeCents : 0,
        needsPriceReview: preview.needsPriceReview || baseQuote.needsPriceReview,
        collectCap: preview.collectCap,
        waiverAmount: preview.waiver,
      };
    } catch (error) {
      console.error("previewCustomerPolicyFee failed:", error);
      return { error: "server" };
    }
  }

  if (action === "cancel") {
    quote.hasSavedPaymentMethod = Boolean(await resolvePolicyPaymentMethod(
      user.id,
      targetRows[0].payment_method_id,
    ));
  }

  return {
    quote,
    appointments: siblings.rows.map(asChangeRow),
    visit: {
      lat: loaded.row.address_lat ?? null,
      lon: loaded.row.address_lon ?? null,
      zip: loaded.row.address_zip,
      serviceId: loaded.row.service_id,
      addOnIds: loaded.row.add_on_ids ?? [],
    },
  };
}


function quoteFromRecovery(payload: ChangeRecoveryPayload): ChangeQuote {
  const first = [...payload.appointments].sort(
    (left, right) => (left.scheduledStart ?? 0) - (right.scheduledStart ?? 0),
  )[0];
  const band = first
    ? changeNoticeBand(first.appointmentDate, first.scheduledStart)
    : "complimentary";
  return {
    action: payload.action,
    band,
    estimatedTotal: 0,
    feeBase: null,
    fee: payload.confirmedFee,
    needsPriceReview: false,
  };
}

function previousWhenFromPayload(payload: ChangeRecoveryPayload) {
  const row = [...payload.appointments].sort(
    (left, right) => (left.scheduledStart ?? 0) - (right.scheduledStart ?? 0),
  )[0];
  if (!row?.appointmentDate || !row.appointmentTime) return null;
  return `${formatAppointmentDateLabel(row.appointmentDate)}, ${row.appointmentTime}`;
}

async function loadChangeRowsByIds(ids: string[]) {
  if (ids.length === 0) return [] as ChangeRow[];
  const admin = createAdminClient();
  const { data, error } = await admin.from("appointments").select(CHANGE_SELECT).in("id", ids);
  if (error) {
    console.error("loadChangeRowsByIds failed:", error.message);
    return [] as ChangeRow[];
  }
  return (data ?? []) as unknown as ChangeRow[];
}

async function loadActiveVisitRows(userId: string, visitId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("appointments")
    .select(CHANGE_SELECT)
    .eq("customer_id", userId)
    .eq("visit_id", visitId)
    .neq("status", "cancelled")
    .order("visit_sequence", { ascending: true });
  if (error) {
    console.error("loadActiveVisitRows failed:", error.message);
    return [] as ChangeRow[];
  }
  return (data ?? []) as unknown as ChangeRow[];
}

function liveFromRows(rows: ChangeRow[]) {
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    appointmentDate: row.appointment_date,
    scheduledStart: row.scheduled_start ?? null,
  }));
}

async function notifyRecoveredChange(input: {
  userId: string;
  payload: ChangeRecoveryPayload;
  contact: CustomerContact | null;
  cardBrand?: string;
  cardLast4?: string;
}) {
  const rows = await loadChangeRowsByIds(input.payload.appointmentIds);
  const appointments = recordsFromRows(rows);
  const remaining =
    input.payload.action === "remove_dog"
      ? recordsFromRows(
          (await loadActiveVisitRows(input.userId, input.payload.visitId)).filter(
            (row) => !input.payload.appointmentIds.includes(row.id),
          ),
        )
      : [];
  await sendChangeConfirmationEmail({
    action: input.payload.action,
    appointments,
    remainingAppointments: remaining,
    contact: input.contact,
    fee: input.payload.confirmedFee,
    cardBrand: input.cardBrand,
    cardLast4: input.cardLast4,
  });
  if (input.payload.action === "reschedule") {
    const previous = previousWhenFromPayload(input.payload);
    if (previous) {
      await notifyMerchantRescheduleCompleted(appointments, previous, input.contact);
    }
  }
  if (input.payload.action === "cancel") {
    await notifyMerchantVisitCancelled(appointments, input.contact);
  }
  if (input.payload.action === "remove_dog") {
    await notifyMerchantPetsChanged(appointments, remaining, input.contact);
  }
}

function resumeError(
  resumed: ResumeResult,
): { error: "change_review" | "slot_unavailable" | "payment_unknown" | "visit_busy" | "server" } | null {
  if (resumed.outcome === "review") return { error: "change_review" };
  if (resumed.outcome === "slot_unavailable") return { error: "slot_unavailable" };
  if (resumed.outcome === "payment_locked") return { error: "payment_unknown" };
  if (resumed.outcome === "not_ready") return { error: "visit_busy" };
  return null;
}

async function resumeVisitChange(
  userId: string,
  claimId: string,
  contact: CustomerContact | null,
  card?: { brand?: string; last4?: string },
) {
  return resumeSavedAppointmentChange({
    claimId,
    loadLive: async (ids) => liveFromRows(await loadChangeRowsByIds(ids)),
    planReschedule: async (payload) => {
      if (!payload.rescheduleTo) return { error: "server" };
      const rows = await loadChangeRowsByIds(payload.appointmentIds);
      if (rows.length !== payload.appointmentIds.length) return { error: "server" };
      return planReschedule(
        rows,
        payload.rescheduleTo.date,
        payload.rescheduleTo.slotStartMinutes,
      );
    },
    afterWrite: async (payload) => {
      if (payload.action === "remove_dog") {
        const compacted = await compactVisitChildStarts(payload.visitId);
        if ("error" in compacted) {
          console.error("compact after policy change failed");
        }
      }
      await notifyRecoveredChange({
        userId,
        payload,
        contact,
        cardBrand: card?.brand,
        cardLast4: card?.last4,
      });
    },
  });
}

export async function applyAppointmentChange(
  input: ApplyAppointmentChangeInput,
): Promise<
  | { ok: true; quote: ChangeQuote }
  | {
      error:
        | "unauthenticated"
        | "not_found"
        | "conflict"
        | "slot_unavailable"
        | "payment_required"
        | "payment_failed"
        | "misconfigured"
        | "weight_required"
        | "allergy_unavailable"
        | "price_review_required"
        | "coverage_review_required"
        | "fee_changed"
        | "visit_busy"
        | "payment_pending"
        | "payment_unknown"
        | "change_review"
        | "server";
    }
> {
  const user = await requireAuthenticatedUser();
  if (!user) return { error: "unauthenticated" };

  const loaded = await loadOwnedAppointmentRecord(user.id, input.appointmentId);
  if ("error" in loaded) return loaded;

  if (loaded.row.visit_id && input.action !== "add_dog") {
    const open = await loadUnfinishedPolicyChange(loaded.row.visit_id);
    if (open?.phase === "review") return { error: "change_review" };
    if (
      open &&
      (open.status === "charged" || open.status === "waived" || open.status === "no_fee")
    ) {
      const contact = await fetchCustomerContact(user.id);
      const resumed = await resumeVisitChange(user.id, open.claimId, contact);
      const failed = resumeError(resumed);
      if (failed) return failed;
      const payload = "payload" in resumed ? resumed.payload : null;
      return {
        ok: true,
        quote: payload ? quoteFromRecovery(payload) : quoteForRows(input.action, [loaded.row]),
      };
    }
    if (
      input.action === "reschedule" &&
      input.date &&
      input.slotStartMinutes != null
    ) {
      const latest = await loadLatestAppliedReschedule(loaded.row.visit_id);
      if (
        latest &&
        latest.date === input.date &&
        latest.slotStartMinutes === input.slotStartMinutes
      ) {
        return {
          ok: true,
          quote: {
            ...quoteForRows("reschedule", [loaded.row]),
            fee: latest.chargedAmount,
            needsPriceReview: false,
          },
        };
      }
    }
  }

  if (loaded.row.status === "cancelled") return { error: "conflict" };

  const siblings = await loadVisitSiblings(user.id, loaded.row);
  if ("error" in siblings) return siblings;

  if (input.action === "add_dog") {
    if (!input.petId || !input.serviceId) return { error: "conflict" };
    const created = await addDogToVisit(user.id, loaded.row, input);
    if ("error" in created) return created;
    return { ok: true, quote: quoteForRows("add_dog", []) };
  }

  const targetRows =
    input.action === "remove_dog"
      ? siblings.rows.filter(
          (row) => row.id === (input.removeAppointmentId ?? input.appointmentId),
        )
      : siblings.rows;

  if (targetRows.length === 0) return { error: "not_found" };
  if (input.action === "remove_dog" && siblings.rows.length < 2) {
    return { error: "conflict" };
  }
  if (
    input.action === "reschedule" &&
    (!input.date || (input.slotStartMinutes == null && !input.timePreference))
  ) {
    return { error: "conflict" };
  }

  const quote = quoteForRows(input.action, targetRows);
  if (quote.needsPriceReview) return { error: "price_review_required" };
  const contact = await fetchCustomerContact(user.id) ??
    (user.email ? { email: user.email, name: null } : null);
  const rescheduleTo = input.action === "reschedule" && input.date
    ? {
        date: input.date,
        slotStartMinutes: input.slotStartMinutes ?? (input.timePreference === "afternoon" ? 12 * 60 : 9 * 60),
      }
    : undefined;
  if (rescheduleTo) {
    const plan = await planReschedule(targetRows, rescheduleTo.date, rescheduleTo.slotStartMinutes);
    if ("error" in plan) return plan;
  }
  const charged = await settleCustomerPolicyFee({
    action: input.action,
    rows: targetRows.map((row) => ({
      ...row,
      scheduled_start: row.scheduled_start ?? null,
    })),
    visitId: loaded.row.visit_id ?? null,
    customerId: user.id,
    customerEmail: contact?.email ?? user.email,
    expectedAmount: input.expectedAmount,
    expectedSurchargeCents: input.expectedSurchargeCents,
    rescheduleTo,
  });
  if ("error" in charged) return charged;
  const billedQuote = { ...quote, fee: charged.fee };
  if (!charged.performChange) return { ok: true, quote: billedQuote };
  const resumed = await resumeVisitChange(user.id, charged.claimId, contact, {
    brand: charged.cardBrand,
    last4: charged.cardLast4,
  });
  const failed = resumeError(resumed);
  if (failed) return failed;
  return { ok: true, quote: billedQuote };
}

async function notifyMerchantRescheduleCompleted(
  appointments: AppointmentRecord[],
  previousWhenLabel: string,
  contact: CustomerContact | null,
) {
  try {
    await notifyMerchantRescheduleCompletedFromAppointments(
      appointments,
      previousWhenLabel,
      {
        customerName: contact?.name ?? null,
        replyTo: contact?.email ?? null,
      },
    );
  } catch (error) {
    console.error("appointment reschedule merchant notify failed:", error);
  }
}

async function notifyMerchantVisitCancelled(
  appointments: AppointmentRecord[],
  contact: CustomerContact | null,
) {
  try {
    await notifyMerchantVisitCancelledFromAppointments(appointments, {
      customerName: contact?.name ?? null,
      replyTo: contact?.email ?? null,
    });
  } catch (error) {
    console.error("appointment cancel merchant notify failed:", error);
  }
}

async function notifyMerchantPetsChanged(
  previous: AppointmentRecord[],
  next: AppointmentRecord[],
  contact: CustomerContact | null,
) {
  try {
    await notifyMerchantVisitPetsChangedFromAppointments(previous, next, {
      customerName: contact?.name ?? null,
      replyTo: contact?.email ?? null,
    });
  } catch (error) {
    console.error("appointment pets changed merchant notify failed:", error);
  }
}

function recordsFromRows(rows: ChangeRow[]): AppointmentRecord[] {
  return rows.map((row) =>
    mapAppointmentRowToRecord(row as unknown as AppointmentRow),
  );
}

async function sendChangeConfirmationEmail({
  action,
  appointments,
  remainingAppointments = [],
  contact,
  fee,
  cardBrand,
  cardLast4,
}: {
  action: AppointmentChangeAction;
  appointments: AppointmentRecord[];
  remainingAppointments?: AppointmentRecord[];
  contact: CustomerContact | null;
  fee: number;
  cardBrand?: string;
  cardLast4?: string;
}) {
  const appointment = appointments[0];
  if (!appointment || !contact) return;
  try {
    await notifyCustomerAppointmentChange(action, appointment, contact, {
      petNames: appointments.map((row) => row.petName),
      serviceLabels: appointments.map(
        (row) => `${row.petName} · ${row.serviceName}`,
      ),
      remainingAppointments,
      manageAppointmentId: remainingAppointments[0]?.id,
      fee,
      feeStatus: fee > 0 ? "paid" : "none",
      cardBrand,
      cardLast4,
    });
  } catch (emailError) {
    console.error("appointment change email failed:", emailError);
  }
}

function durationDecisionForRow(row: ChangeRow) {
  const pet = Array.isArray(row.pets) ? row.pets[0] : row.pets;
  return resolveAppointmentDuration({
    storedMinutes: row.estimated_duration_minutes,
    status: row.status,
    appointmentDate: row.appointment_date,
    serviceEndedAt: row.service_ended_at,
    liveEstimateMinutes:
      liveServiceDurationMinutes(
        row.service_id,
        pet?.weight_lbs,
        row.add_on_ids ?? [],
      ) ?? 0,
  });
}

async function planReschedule(
  rows: ChangeRow[],
  date: string,
  slotStartMinutes: number,
): Promise<
  | {
      ok: true;
      plan: {
        appointments: Array<{
          id: string;
          appointmentTime: string | null;
          scheduledStart: number;
          timePreference: "morning" | "afternoon" | null;
        }>;
      };
    }
  | { error: "server" | "slot_unavailable" }
> {
  const ordered = [...rows].sort(
    (left, right) => (left.visit_sequence ?? 0) - (right.visit_sequence ?? 0),
  );
  if (ordered.some((row) => !hasVisitSequence(row.visit_sequence))) {
    return { error: "server" };
  }
  const first = ordered[0];
  if (!first) return { error: "server" };
  if (first.address_lat == null || first.address_lon == null) {
    return { error: "server" as const };
  }

  const decisions = ordered.map(durationDecisionForRow);
  if (decisions.some((decision) => decision.unknown || decision.minutes == null)) {
    return { error: "slot_unavailable" };
  }
  const durations = decisions.map((decision) => decision.minutes ?? 0);
  const totalDuration = durations.reduce((sum, minutes) => sum + minutes, 0);
  const base = await getBaseGeoPoint();
  const assignment = base
    ? await assignArrivalWindow({
        date,
        point: { lat: first.address_lat, lon: first.address_lon },
        zip: first.address_zip,
        durationMinutes: totalDuration,
        slotStartMinutes,
        base,
        excludeAppointmentIds: ordered.map((entry) => entry.id),
      })
    : { error: "misconfigured" as const };
  const schedule = resolveArrivalForBooking(assignment, slotStartMinutes);
  if ("error" in schedule) return { error: "slot_unavailable" as const };
  const allowed = await assertVisitScheduleAllowed({
    date,
    visitStartMinutes: schedule.scheduledStart,
    durations,
    excludeAppointmentIds: ordered.map((entry) => entry.id),
  });
  if ("error" in allowed) {
    return {
      error: allowed.error === "slot_unavailable" ? "slot_unavailable" : "server",
    };
  }

  const planned = scheduleVisitPetChain({
    visitStartMinutes: schedule.scheduledStart,
    durations,
  });
  if (!planned.ok) return { error: "slot_unavailable" as const };
  return {
    ok: true,
    plan: {
      appointments: ordered.map((row, index) => ({
        id: row.id,
        appointmentTime: planned.slots[index]!.appointmentTime,
        scheduledStart: planned.slots[index]!.scheduledStart,
        timePreference: planned.slots[index]!.usedPreference,
      })),
    },
  };
}

async function resolvePaymentMethod(
  customerId: string,
  appointmentMethodId: string | null,
): Promise<{
  id: string;
  stripePaymentMethodId: string;
  brand?: string;
  last4?: string;
} | null> {
  const admin = createAdminClient();
  const query = admin
    .from("payment_methods")
    .select("id, stripe_payment_method_id, brand, last4")
    .eq("customer_id", customerId);

  const { data } = appointmentMethodId
    ? await query.eq("id", appointmentMethodId).maybeSingle()
    : await query.order("is_default", { ascending: false }).limit(1).maybeSingle();

  if (data?.id && data.stripe_payment_method_id) {
    return {
      id: data.id as string,
      stripePaymentMethodId: data.stripe_payment_method_id as string,
      brand: (data.brand as string | null) ?? undefined,
      last4: (data.last4 as string | null) ?? undefined,
    };
  }

  if (appointmentMethodId) {
    const { data: fallback } = await admin
      .from("payment_methods")
      .select("id, stripe_payment_method_id, brand, last4")
      .eq("customer_id", customerId)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (fallback?.id && fallback.stripe_payment_method_id) {
      return {
        id: fallback.id as string,
        stripePaymentMethodId: fallback.stripe_payment_method_id as string,
        brand: (fallback.brand as string | null) ?? undefined,
        last4: (fallback.last4 as string | null) ?? undefined,
      };
    }
  }

  return null;
}

export async function addStaffDogToVisit(appointmentId: string, petId: string, serviceId: string) {
  const session = await getStaffSession();
  if ("error" in session) return { error: session.error };
  const { data, error } = await createAdminClient()
    .from("appointments")
    .select(CHANGE_SELECT)
    .eq("id", appointmentId)
    .maybeSingle();
  if (error) return { error: "server" as const };
  if (!data) return { error: "not_found" as const };
  const row = data as unknown as ChangeRow;
  if (!row.visit_id || !["confirmed", "pending_confirmation"].includes(row.status)) {
    return { error: "conflict" as const };
  }
  return addDogToVisit(row.customer_id, row, { appointmentId, action: "add_dog", petId, serviceId }, true);
}

async function addDogToVisit(
  userId: string,
  visit: ChangeRow,
  input: ApplyAppointmentChangeInput,
  staff = false,
): Promise<
  | { appointment: AppointmentRecord }
  | {
      error:
        | "conflict"
        | "server"
        | "not_found"
        | "payment_required"
        | "slot_unavailable"
        | "weight_required"
        | "allergy_unavailable";
    }
> {
  if (!input.petId || !input.serviceId) return { error: "conflict" as const };
  if (visit.address_lat == null || visit.address_lon == null) {
    return { error: "server" as const };
  }

  const admin = createAdminClient();
  const { data: petRow, error: petError } = await admin
    .from("pets")
    .select(PET_SELECT)
    .eq("id", input.petId)
    .eq("customer_id", userId)
    .is("archived_at", null)
    .maybeSingle();

  if (petError) {
    console.error("addDogToVisit pet failed:", petError.message);
    return { error: "server" as const };
  }
  if (!petRow) return { error: "not_found" as const };

  let pet = mapPetRowToRecord(petRow as PetRow);
  const bookedWeight = bookingWeightLbs(pet.weightLbs);
  if (bookedWeight == null) return { error: "weight_required" };
  try {
    const [enriched] = await attachVaccinationSummaries([pet]);
    if (enriched) pet = enriched;
  } catch (vaccinationError) {
    console.error("addDogToVisit vaccination summary failed:", vaccinationError);
  }

  const serviceId = canonicalServiceId(input.serviceId);
  if (isRetiredSpaService(serviceId)) return { error: "conflict" as const };
  const service = getBookableServicesForPet(bookedWeight, { includeMembersOnly: true }).find((entry) => entry.id === serviceId);
  if (!service) return { error: "conflict" as const };
  const spaGoals = spaGoalsForService(service.id, input.spaGoals);
  if (!spaGoals.ok) return { error: "conflict" as const };
  const allergy = await loadBookingAllergySnapshot(
    userId,
    input.petId,
    service.name,
  );
  if (!allergy.ok) {
    console.error("addDogToVisit allergy profile could not be read");
  }
  const allergySnapshot = allergySnapshotForBooking(allergy);

  const selection = { serviceId: service.id, addOnIds: input.addOnIds ?? [], addOnOptions: input.addOnOptions ?? {} };
  const priced = quoteAddedDogServices(selection, bookedWeight, pet.fixedServicePrices);
  if (!priced.ok) return { error: "conflict" as const };
  const paymentMethod = await resolvePaymentMethod(
    userId,
    visit.payment_method_id,
  );
  if (!paymentMethod && !staff) return { error: "payment_required" as const };
  if (!visit.visit_id) return { error: "server" as const };
  const sequences = await visitSequences(visit.visit_id);
  if ("error" in sequences) return sequences;

  const family = await loadVisitSiblings(userId, visit);
  if ("error" in family) return family;
  if (staff && family.rows.some((row) => {
    const parent = Array.isArray(row.visits) ? row.visits[0] : row.visits;
    return row.service_started_at || row.service_ended_at ||
      parent?.service_started_at || parent?.service_ended_at ||
      row.appointment_date !== visit.appointment_date;
  })) return { error: "conflict" };
  const existing = family.rows.find(row => row.pet_id === input.petId);
  if (existing) {
    const record = mapAppointmentRowToRecord(existing);
    const sameExtras = JSON.stringify([...(existing.add_on_ids ?? [])].sort()) === JSON.stringify([...selection.addOnIds].sort());
    const sameOptions = selection.addOnIds.every(id => (record.addOnOptions[id] ?? "") === (selection.addOnOptions[id] ?? ""));
    if (existing.service_id === service.id && sameExtras && sameOptions &&
        (staff || existing.add_on_options?.__customerAddDogRequest === "true")) {
      return { appointment: record };
    }
    return { error: "conflict" };
  }
  const ordered = [...family.rows].sort(
    (left, right) => (left.visit_sequence ?? 0) - (right.visit_sequence ?? 0),
  );
  if (ordered.some((row) => !hasVisitSequence(row.visit_sequence))) {
    return { error: "conflict" as const };
  }
  const starts = staff
    ? ordered.flatMap((row) => row.scheduled_start == null ? [] : [row.scheduled_start])
    : sequences.starts;
  if (starts.length === 0) return { error: "slot_unavailable" as const };
  const visitStart = Math.min(...starts);

  const durationMinutes = estimateServiceDurationMinutes(
    service.id,
    bookedWeight,
    selection.addOnIds,
  );
  const siblingDecisions = ordered.map(durationDecisionForRow);
  if (siblingDecisions.some((decision) => decision.unknown || decision.minutes == null)) {
    return { error: "conflict" as const };
  }
  const durations = [
    ...siblingDecisions.map((decision) => decision.minutes ?? 0),
    durationMinutes,
  ];
  const allowed = await assertVisitScheduleAllowed({
    date: visit.appointment_date,
    visitStartMinutes: visitStart,
    durations,
    point: { lat: visit.address_lat, lon: visit.address_lon },
    excludeAppointmentIds: ordered.map((row) => row.id),
  });
  if ("error" in allowed) {
    return {
      error: allowed.error === "slot_unavailable" ? "slot_unavailable" : "server",
    };
  }
  const planned = scheduleVisitPetChain({
    visitStartMinutes: visitStart,
    durations,
  });
  const schedule = planned.ok ? planned.slots[planned.slots.length - 1] : null;
  if (!schedule) return { error: "slot_unavailable" as const };

  const vaccinationStatus = vaccinationStatusSnapshotForBooking(pet);
  const status = staff && ordered.every((row) => row.status === "confirmed")
    ? "confirmed" : "pending_confirmation";
  const customerConfirmation = staff && status === "pending_confirmation"
    ? ordered.find((row) => row.status === "pending_confirmation" && row.customer_confirm_token_hash)
    : undefined;
  const servicePrice = guestBookingStoredServicePrice(priced.quote);
  const visitSequence = nextVisitSequence(sequences.sequences);

  const { data, error } = await admin
    .from("appointments")
    .insert({
      customer_id: userId,
      visit_id: visit.visit_id,
      pet_id: input.petId,
      service_id: service.id,
      service_name: getServiceDisplayName(service.id, service.name),
      add_on_ids: selection.addOnIds,
      add_on_options: {
        ...guestBookingStoredAddOnOptions(priced.quote, selection.addOnOptions),
        ...(staff ? {} : { __customerAddDogRequest: "true" }),
      },
      spa_goals: spaGoals.goals,
      allergy_snapshot: allergySnapshot,
      address_street: visit.address_street,
      address_city: visit.address_city,
      address_state: visit.address_state,
      address_zip: visit.address_zip,
      travel_distance_miles: Number(visit.travel_distance_miles),
      travel_fee: 0,
      service_price: servicePrice,
      estimated_duration_minutes: durationMinutes,
      visit_sequence: visitSequence,
      appointment_date: visit.appointment_date,
      appointment_time: schedule.appointmentTime,
      scheduled_start: schedule.scheduledStart,
      time_preference: schedule.usedPreference,
      address_lat: visit.address_lat,
      address_lon: visit.address_lon,
      timezone: business.booking.timezone,
      estimated_total: priced.quote.estimatedServicePrice,
      new_client_deposit: 0,
      payment_method_id: paymentMethod?.id ?? null,
      vaccination_status_at_booking: vaccinationStatus,
      status,
      confirmed_at: status === "confirmed" ? new Date().toISOString() : null,
      ...(customerConfirmation ? {
        staff_created: true,
        customer_confirm_token_hash: customerConfirmation.customer_confirm_token_hash,
        customer_confirm_expires_at: customerConfirmation.customer_confirm_expires_at,
      } : {}),
    })
    .select(CHANGE_SELECT)
    .single();

  if (error || !data) {
    console.error("addDogToVisit insert failed:", error?.message);
    if (error?.code === "23505") return { error: "slot_unavailable" as const };
    return { error: "server" as const };
  }

  const appointment = mapAppointmentRowToRecord(data as unknown as AppointmentRow);
  let contact: CustomerContact | null = null;
  try {
    contact = await fetchCustomerContact(userId);
    if (contact) {
      if (staff && status === "confirmed") {
        await notifyCustomerAppointmentConfirmed(appointment, contact, undefined, `staff_confirmed:add-dog:${appointment.id}`);
      } else if (!staff) {
        await notifyCustomerAppointmentChange("add_dog", appointment, contact);
      }
    }
  } catch (emailError) {
    console.error("addDogToVisit email failed:", emailError);
  }
  await notifyMerchantPetsChanged(
    recordsFromRows(ordered),
    [...recordsFromRows(ordered), appointment],
    contact,
  );

  if (visit.visit_id) {
    await compactVisitChildStarts(visit.visit_id, staff ? visitStart : undefined);
  }

  return { appointment };
}
