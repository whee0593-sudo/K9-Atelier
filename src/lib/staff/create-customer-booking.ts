import { formatMinutesLabel } from "@/lib/appointments/closures";
import { hasServiceAddress } from "@/lib/staff/booking-address";
import { staffBookingLocation } from "@/lib/staff/booking-location";
import { listPaymentMethodsForCustomer } from "@/lib/payments/service";
import { usableConfirmationCards } from "@/lib/staff/customer-confirm-status";
import { mapFixedServicePrices } from "@/lib/pets/fixed-prices";
import { notifyMerchantVisitCreatedFromAppointments } from "@/lib/communications/merchant-notices";
import { business } from "@/lib/business";
import { resolveArrivalForBooking } from "@/lib/appointments/arrival-window";
import {
  assignArrivalWindow,
  claimDayPlan,
  loadOccupiedStops,
} from "@/lib/appointments/schedule";
import {
  preferenceFromStart,
  buildSameAddressCompanionInsertion,
  buildStaffOverrideCompanionInsertion,
} from "@/lib/booking-schedule";
import {
  createStaffVisit,
  type StaffVisitAppointmentInsert,
} from "@/lib/visits/persist";
import {
  mapAppointmentRowToRecord,
} from "@/lib/appointments/map";
import type {
  AppointmentRecord,
  AppointmentRow,
} from "@/lib/appointments/types";
import { mapValidatedInputToInsertRow } from "@/lib/pets/map";
import { loadBookingAllergySnapshot } from "@/lib/appointments/service";
import { PET_SELECT } from "@/lib/pets/types";
import { allergySnapshotForBooking } from "@/lib/allergies";
import {
  addOnSelectionMessage,
  allBookableServices,
} from "@/lib/services";
import { staffAppointmentPriceDrafts } from "@/lib/staff/staff-appointment-drafts";
import { effectiveTravelFee } from "@/lib/visits/travel-fee";
import { keepPrimaryIfReferralFails } from "@/lib/referrals/allocate-code";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseAdminConfig } from "@/lib/supabase/env";
import { getStaffSession } from "@/lib/staff/auth";
import { describeStaffScheduleConflict } from "@/lib/staff/schedule-conflict";
import { isInternalCustomerEmail, isOwnerEmail, normalizeStaffEmail } from "@/lib/staff/owner";
import { isFrozenAuthUser } from "@/lib/auth/frozen-account";
import {
  buildCommunicationContext,
  communicationFingerprint,
} from "@/lib/communications/context";
import { isCommunicationAccepted } from "@/lib/communications/result";
import { isEmailConfigured, sendEmail, siteUrl } from "@/lib/email/resend";
import { isSmsConfigured, sendSms } from "@/lib/sms/twilio";
import { digitsOnly } from "@/lib/sms/phone";
import type {
  StaffBookingPetInput,
  StaffCustomerBookingInput,
} from "@/lib/staff/create-customer-booking-input";
import {
  createCustomerConfirmToken,
  customerConfirmExpiryIso,
  customerConfirmPath,
} from "@/lib/staff/customer-confirm-token";
import {
  buildStaffBookingInviteEmail,
  buildStaffBookingInviteSms,
  buildStaffCreatedBookingEmail,
  buildStaffCreatedBookingSms,
} from "@/lib/staff/customer-booking-copy";

const APPOINTMENT_SELECT = `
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
  visit_id,
  service_price,
  estimated_duration_minutes,
  created_at,
  pets ( name, breed )
`;

export type StaffCreatedBookingResult = {
  mode: "invite" | "booking";
  appointment: AppointmentRecord | null;
  customer: {
    id: string | null;
    email: string;
    firstName: string;
    createdAccount: boolean;
  };
  confirmUrl: string;
  emailed: boolean;
  texted: boolean;
  fixedPricesSaved?: boolean;
};

function phonePlaceholderEmail(phone: string) {
  return `sms.${digitsOnly(phone)}@customers.k9atelier.com`;
}

async function findAuthUserByEmail(
  admin: ReturnType<typeof createAdminClient>,
  email: string,
) {
  const normalized = normalizeStaffEmail(email);
  let page = 1;
  while (page <= 10) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) {
      console.error("findAuthUserByEmail failed:", error.message);
      return { error: "server" as const };
    }
    const match = data.users.find(
      (user) => user.email && normalizeStaffEmail(user.email) === normalized,
    );
    if (match) return { user: match };
    if (data.users.length < 200) return { user: null };
    page += 1;
  }
  return { user: null };
}

async function findCustomerIdByPhone(
  admin: ReturnType<typeof createAdminClient>,
  phone: string,
) {
  const { data, error } = await admin
    .from("profiles")
    .select("id, email")
    .eq("phone", phone)
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("findCustomerIdByPhone failed:", error.message);
    return { error: "server" as const };
  }
  if (!data?.id) return { profile: null };
  return { profile: data as { id: string; email: string | null } };
}

async function isStaffAccount(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  email: string,
) {
  if (isOwnerEmail(email)) return true;
  const { data } = await admin
    .schema("private")
    .from("staff_members")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  return Boolean(data);
}

async function resolveOrCreateCustomer(
  admin: ReturnType<typeof createAdminClient>,
  input: StaffCustomerBookingInput,
): Promise<
  | { userId: string; email: string; createdAccount: boolean }
  | { error: "conflict" | "server"; message?: string }
> {
  const accountEmail =
    input.email ?? (input.phone ? phonePlaceholderEmail(input.phone) : null);
  if (!accountEmail) {
    return { error: "conflict", message: "Enter a customer email or mobile phone." };
  }

  if (input.phone && !input.email) {
    const byPhone = await findCustomerIdByPhone(admin, input.phone);
    if ("error" in byPhone) return { error: "server" };
    if (byPhone.profile) {
      const { data: authUser, error } = await admin.auth.admin.getUserById(
        byPhone.profile.id,
      );
      if (error || !authUser.user) return { error: "server" };
      if (isFrozenAuthUser(authUser.user)) {
        return {
          error: "conflict",
          message: "That customer account is frozen. Unfreeze it before booking.",
        };
      }
      const profileEmail =
        byPhone.profile.email?.trim() ||
        authUser.user.email ||
        accountEmail;
      if (await isStaffAccount(admin, byPhone.profile.id, profileEmail)) {
        return {
          error: "conflict",
          message: "That phone belongs to a staff account.",
        };
      }
      return {
        userId: byPhone.profile.id,
        email: profileEmail,
        createdAccount: false,
      };
    }
  }

  const existing = await findAuthUserByEmail(admin, accountEmail);
  if ("error" in existing) return { error: "server" };

  if (existing.user) {
    if (isFrozenAuthUser(existing.user)) {
      return {
        error: "conflict",
        message: "That customer account is frozen. Unfreeze it before booking.",
      };
    }
    if (await isStaffAccount(admin, existing.user.id, accountEmail)) {
      return {
        error: "conflict",
        message: "That email belongs to a staff account.",
      };
    }
    return {
      userId: existing.user.id,
      email: accountEmail,
      createdAccount: false,
    };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: accountEmail,
    email_confirm: true,
    user_metadata: {
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
    },
    app_metadata: {
      staff_created: true,
      unclaimed: true,
      phone_placeholder_email: !input.email && Boolean(input.phone),
    },
  });
  if (error || !data.user) {
    console.error("createStaffCustomerBooking createUser failed:", error?.message);
    return { error: "server" };
  }

  return {
    userId: data.user.id,
    email: accountEmail,
    createdAccount: true,
  };
}

async function sendInviteMessages(
  input: StaffCustomerBookingInput,
  bookUrl: string,
  createdAccount: boolean,
) {
  let emailed = false;
  let texted = false;
  if (input.notifyEmail && input.email && isEmailConfigured()) {
    const email = buildStaffBookingInviteEmail({
      firstName: input.firstName,
      bookUrl,
      createdAccount,
    });
    emailed = isCommunicationAccepted(
      await sendEmail({
        to: input.email,
        subject: email.subject,
        text: email.text,
        html: email.html,
        communication: buildCommunicationContext({
          notificationType: "staff_booking_invite",
          recipient: input.email,
          fingerprint: communicationFingerprint(bookUrl),
        }),
      }),
    );
  }
  if (input.notifySms && input.phone && isSmsConfigured()) {
    texted = isCommunicationAccepted(
      await sendSms({
        to: input.phone,
        body: buildStaffBookingInviteSms(bookUrl),
        communication: buildCommunicationContext({
          notificationType: "staff_booking_invite",
          recipient: input.phone,
          fingerprint: communicationFingerprint(bookUrl),
        }),
      }),
    );
  }
  return { emailed, texted };
}

async function createStaffCustomerInvite(
  input: StaffCustomerBookingInput,
): Promise<
  | { booking: StaffCreatedBookingResult }
  | {
      error: "unauthenticated" | "forbidden" | "conflict" | "misconfigured" | "server";
      message?: string;
    }
> {
  const session = await getStaffSession();
  if ("error" in session) return { error: session.error };

  const bookUrl = siteUrl("/book");

  // Phone-only invites can send the public booking link without creating an account.
  if (!input.email && input.phone) {
    if (!hasSupabaseAdminConfig()) {
      const { emailed, texted } = await sendInviteMessages(input, bookUrl, false);
      return {
        booking: {
          mode: "invite",
          appointment: null,
          customer: {
            id: null,
            email: "",
            firstName: input.firstName,
            createdAccount: false,
          },
          confirmUrl: bookUrl,
          emailed,
          texted,
        },
      };
    }
  }

  if (!hasSupabaseAdminConfig()) return { error: "misconfigured" };

  try {
    const admin = createAdminClient();
    const customer = await resolveOrCreateCustomer(admin, input);
    if ("error" in customer) return customer;

    const { error: profileError } = await admin
      .from("profiles")
      .update({
        first_name: input.firstName || null,
        last_name: input.lastName || null,
        phone: input.phone,
      })
      .eq("id", customer.userId);
    if (profileError) {
      console.error(
        "createStaffCustomerInvite profile update failed:",
        profileError.message,
      );
      return { error: "server" };
    }

    const { emailed, texted } = await sendInviteMessages(
      input,
      bookUrl,
      customer.createdAccount,
    );

    return {
      booking: {
        mode: "invite",
        appointment: null,
        customer: {
          id: customer.userId,
          email: input.email ?? customer.email,
          firstName: input.firstName,
          createdAccount: customer.createdAccount,
        },
        confirmUrl: bookUrl,
        emailed,
        texted,
      },
    };
  } catch (error) {
    console.error("createStaffCustomerInvite failed:", error);
    return { error: "server" };
  }
}

async function saveBookingPet(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  pet: StaffBookingPetInput,
): Promise<
  | { pet: { id: string } }
  | { error: "conflict" | "server"; message?: string }
> {
  if (pet.id) {
    const { data: existing, error: existingError } = await admin
      .from("pets")
      .select("id, customer_id, archived_at")
      .eq("id", pet.id)
      .maybeSingle();
    if (existingError) {
      console.error(
        "createStaffCustomerBooking pet lookup failed:",
        existingError.message,
      );
      return { error: "server" };
    }
    if (
      !existing ||
      existing.customer_id !== userId ||
      existing.archived_at != null
    ) {
      return {
        error: "conflict",
        message: "That dog is not on this customer's file.",
      };
    }

    const { data: updated, error: updateError } = await admin
      .from("pets")
      .update({
        name: pet.name,
        breed: pet.breed,
        weight_lbs: pet.weightLbs,
        ...(pet.groomingSchedule ? { grooming_schedule: pet.groomingSchedule } : {}),
      })
      .eq("id", pet.id)
      .select(PET_SELECT)
      .single();
    if (updateError || !updated) {
      console.error(
        "createStaffCustomerBooking pet update failed:",
        updateError?.message,
      );
      return { error: "server" };
    }
    return { pet: updated as { id: string } };
  }

  const { data: petRow, error: petError } = await admin
    .from("pets")
    .insert({
      customer_id: userId,
      ...mapValidatedInputToInsertRow(pet),
    })
    .select(PET_SELECT)
    .single();
  if (petError || !petRow) {
    console.error(
      "createStaffCustomerBooking pet insert failed:",
      petError?.message,
    );
    return { error: "server" };
  }
  return { pet: petRow as { id: string } };
}

function staffVisitDurations(
  input: StaffCustomerBookingInput,
): { ok: true; durations: number[] } | { ok: false; error: "conflict"; message: string } {
  const pricing = staffAppointmentPriceDrafts(
    input.pets.map((pet) => ({
      weightLbs: pet.weightLbs,
      serviceIds:
        pet.serviceIds.length > 0
          ? pet.serviceIds
          : pet.serviceId
            ? [pet.serviceId]
            : [],
      serviceOptionNames: pet.serviceOptionNames,
      servicePrices: pet.servicePrices,
      addOnIds: pet.addOnIds,
      addOnOptions: pet.addOnOptions,
    })),
    0,
  );
  if (!pricing.ok) return { ok: false, error: "conflict", message: pricing.message };
  return { ok: true, durations: pricing.drafts.map((draft) => draft.durationMinutes) };
}

export async function createStaffCustomerBooking(
  input: StaffCustomerBookingInput,
): Promise<
  | { booking: StaffCreatedBookingResult }
  | {
      error:
        | "unauthenticated"
        | "forbidden"
        | "conflict"
        | "slot_unavailable"
        | "schedule_conflict"
        | "outside_area"
        | "misconfigured"
        | "allergy_unavailable"
        | "server";
      message?: string;
    }
> {
  if (input.mode === "invite") {
    return createStaffCustomerInvite(input);
  }

  const session = await getStaffSession();
  if ("error" in session) return { error: session.error };
  if (!hasSupabaseAdminConfig()) return { error: "misconfigured" };

  const address = input.address ?? { street: "", city: "", state: "", zip: "" };
  const needsAddress = !hasServiceAddress(input.address);
  const serviceId = input.serviceId;
  const serviceName = input.serviceName;
  const appointmentDate = input.appointmentDate;
  const slotStartMinutes = input.slotStartMinutes;
  if (
    !serviceId ||
    !serviceName ||
    !appointmentDate ||
    slotStartMinutes == null ||
    input.pets.length === 0
  ) {
    return { error: "conflict", message: "No appointment has been created. Complete the dog, service, date, and start time." };
  }

  const location = await staffBookingLocation(input.address);
  if ("error" in location) return location;
  const { base, destination, quote } = location;

  for (const pet of input.pets) {
    const petServiceIds =
      pet.serviceIds.length > 0
        ? pet.serviceIds
        : pet.serviceId
          ? [pet.serviceId]
          : [];
    const addOnMessage = addOnSelectionMessage(petServiceIds, pet.addOnIds);
    if (addOnMessage) {
      return { error: "conflict", message: addOnMessage };
    }
  }

  const firstPet = input.pets[0];
  if (!firstPet) {
    return createStaffCustomerInvite(input);
  }

  const firstServiceId = firstPet.serviceId ?? serviceId;
  const firstService = allBookableServices().find(
    (entry) => entry.id === firstServiceId,
  );
  if (!firstService || !firstServiceId) {
    return { error: "conflict", message: "Unknown service." };
  }

  const existingPetIds = input.pets.flatMap(pet => pet.id ? [pet.id] : []);
  const priceRows = existingPetIds.length ? await createAdminClient().from("pets")
    .select("id, pet_service_prices ( service_id, amount )").in("id", existingPetIds).is("archived_at", null) : { data: [], error: null };
  if (priceRows.error) return { error: "server" };
  const fixedPricesByPet = new Map((priceRows.data ?? []).map(row => [row.id, mapFixedServicePrices(row.pet_service_prices)]));

  const pricedVisit = staffAppointmentPriceDrafts(
    input.pets.map((pet) => ({
      weightLbs: pet.weightLbs,
      fixedServicePrices: pet.id ? fixedPricesByPet.get(pet.id) : undefined,
      serviceIds:
        pet.serviceIds.length > 0
          ? pet.serviceIds
          : pet.serviceId
            ? [pet.serviceId]
            : serviceId
              ? [serviceId]
              : [],
      serviceOptionNames: pet.serviceOptionNames,
      servicePrices: pet.servicePrices,
      addOnIds: pet.addOnIds,
      addOnOptions: pet.addOnOptions,
    })),
    effectiveTravelFee(quote.fee, input.travelFeeOverride),
  );
  if (!pricedVisit.ok) {
    return { error: "conflict", message: pricedVisit.message };
  }
  const firstDurationMinutes = pricedVisit.drafts[0]?.durationMinutes ?? 0;
  const plannedVisits = staffVisitDurations(input);
  if (!plannedVisits.ok) {
    return { error: plannedVisits.error, message: plannedVisits.message };
  }
  const occupied = await loadOccupiedStops(appointmentDate);
  if ("error" in occupied) return occupied;
  const scheduleConflict = describeStaffScheduleConflict({
    startMinutes: slotStartMinutes,
    durations: plannedVisits.durations,
    stops: occupied.stops,
  });
  const overrideSchedule = Boolean(
    scheduleConflict && input.acknowledgeScheduleConflict,
  );
  if (scheduleConflict && !input.acknowledgeScheduleConflict) {
    return { error: "schedule_conflict", message: scheduleConflict };
  }
  const firstAssignment = base && destination ? await assignArrivalWindow({
    date: appointmentDate, point: destination, zip: address.zip,
    durationMinutes: firstDurationMinutes, slotStartMinutes, base,
    allowUnfittedStart: overrideSchedule, staffBooking: true,
    acknowledgeScheduleConflict: input.acknowledgeScheduleConflict,
  }) : { insertion: { appointmentTime: formatMinutesLabel(slotStartMinutes), scheduledStart: slotStartMinutes, usedPreference: preferenceFromStart(slotStartMinutes) } };
  if ("error" in firstAssignment && firstAssignment.error === "schedule_conflict") {
    return firstAssignment;
  }
  const firstSchedule = resolveArrivalForBooking(firstAssignment, slotStartMinutes);
  if ("error" in firstSchedule) return { error: "slot_unavailable" };

  if (destination) {
    const claimed = await claimDayPlan(appointmentDate, address.zip, destination, {
      allowOutsideZone: input.acknowledgeScheduleConflict,
    });
    if ("error" in claimed) {
      if (claimed.error === "slot_unavailable") {
        return { error: "schedule_conflict", message: claimed.message };
      }
      console.error("createStaffCustomerBooking day plan was not claimed; booking continues:", claimed.error);
    }
  }

  try {
    const admin = createAdminClient();
    const customer = await resolveOrCreateCustomer(admin, input);
    if ("error" in customer) return customer;
    const { userId, email: accountEmail, createdAccount } = customer;

    const { error: profileError } = await admin
      .from("profiles")
      .update({
        first_name: input.firstName || null,
        last_name: input.lastName || null,
        phone: input.phone,
      })
      .eq("id", userId);
    if (profileError) {
      console.error(
        "createStaffCustomerBooking profile update failed:",
        profileError.message,
      );
    }

    const confirm = createCustomerConfirmToken();
    const confirmExpiresAt = customerConfirmExpiryIso();
    let requiresCard = true;
    try {
      const methods = await listPaymentMethodsForCustomer(userId);
      requiresCard = !methods || usableConfirmationCards(methods).length === 0;
    } catch (error) {
      console.error("Could not check saved cards for staff booking:", error);
    }
    const requiresEmail = isInternalCustomerEmail(accountEmail);
    const requiresPhone = !input.phone;
    const requiresProfileCompletion = needsAddress || requiresCard || requiresEmail || requiresPhone;
    const status = requiresProfileCompletion ? "pending_confirmation" : "confirmed";
    const confirmedAt = status === "confirmed" ? new Date().toISOString() : null;
    const visitAppointments: StaffVisitAppointmentInsert[] = [];
    let previousStart = firstSchedule.scheduledStart;
    let previousDuration = firstDurationMinutes;
    let visitIndex = 0;
    const fixedPriceUpdates: { pet_id: string; service_id: string; amount: number; updated_by: string }[] = [];

    for (const [petIndex, pet] of input.pets.entries()) {
      const savedPet = await saveBookingPet(admin, userId, pet);
      if ("error" in savedPet) return savedPet;
      const petRow = savedPet.pet;
      pet.serviceIds.forEach((serviceId, index) => {
        const amount = pet.servicePrices[index];
        if (amount != null) fixedPriceUpdates.push({pet_id: petRow.id as string, service_id: serviceId, amount, updated_by: session.user.id});
      });


      await keepPrimaryIfReferralFails(petRow, async () => {
        const { ensurePetReferralCode } = await import("@/lib/referrals/service");
        await ensurePetReferralCode({
          petId: petRow.id as string,
          petName: pet.name,
          ownerCustomerId: userId,
        });
      });

      const dogDrafts = pricedVisit.drafts.filter(
        (draft) => draft.dogIndex === petIndex,
      );

      for (const draft of dogDrafts) {
        const durationMinutes = draft.durationMinutes;
        const companion =
          visitIndex === 0
            ? null
            : overrideSchedule
              ? buildStaffOverrideCompanionInsertion(
                  previousStart,
                  previousDuration,
                  durationMinutes,
                )
              : buildSameAddressCompanionInsertion(
                  previousStart,
                  previousDuration,
                  durationMinutes,
                );
        if (visitIndex > 0 && !companion) {
          return {
            error: "slot_unavailable",
            message:
              "Not enough time left that day to schedule every service from the selected start time.",
          };
        }
        const insertion =
          visitIndex === 0
            ? firstSchedule
            : {
                appointmentTime: companion!.appointmentTime,
                scheduledStart: companion!.scheduledStart,
                timePreference: companion!.usedPreference,
              };

        const allergy = await loadBookingAllergySnapshot(
          userId,
          petRow.id as string,
          draft.serviceName,
        );
        if (!allergy.ok) {
          console.error("createStaffCustomerBooking allergy profile could not be read");
        }
        const allergySnapshot = allergySnapshotForBooking(allergy);
        visitAppointments.push({
          customer_id: userId,
          pet_id: petRow.id as string,
          service_id: draft.serviceId,
          service_name: draft.serviceName,
          add_on_ids: draft.addOnIds,
          add_on_options: draft.addOnOptions,
          spa_goals: [],
          allergy_snapshot: allergySnapshot,
          address_street: address.street,
          address_city: address.city,
          address_state: address.state,
          address_zip: address.zip,
          travel_distance_miles: quote.distanceMiles,
          travel_fee: draft.travelFee,
          service_price: draft.servicePrice,
          estimated_duration_minutes: durationMinutes,
          visit_sequence: visitIndex + 1,
          appointment_date: appointmentDate,
          appointment_time: insertion.appointmentTime,
          scheduled_start: insertion.scheduledStart,
          time_preference: insertion.timePreference,
          address_lat: destination?.lat ?? null,
          address_lon: destination?.lon ?? null,
          timezone: business.booking.timezone,
          estimated_total: draft.estimatedTotal,
          new_client_deposit: 0,
          payment_method_id: null,
          vaccination_status_at_booking: "missing",
          status,
          confirmed_at: confirmedAt,
          staff_created: true,
          customer_confirm_token_hash: confirm.hash,
          customer_confirm_expires_at: confirmExpiresAt,
        });
        previousStart = insertion.scheduledStart;
        previousDuration = durationMinutes;
        visitIndex += 1;
      }
    }

    if (visitAppointments.length === 0) {
      return { error: "conflict", message: "Choose a service for each dog." };
    }

    const created = await createStaffVisit({
      visit: {
        customer_id: userId,
        service_date: appointmentDate,
        scheduled_start: firstSchedule.scheduledStart,
        time_preference: firstSchedule.timePreference,
        timezone: business.booking.timezone,
        status,
        address_street: address.street,
        address_city: address.city,
        address_state: address.state,
        address_zip: address.zip,
        address_lat: destination?.lat ?? null,
        address_lon: destination?.lon ?? null,
        travel_distance_miles: quote.distanceMiles,
        travel_fee: effectiveTravelFee(quote.fee, input.travelFeeOverride),
        travel_fee_automatic: quote.fee,
        travel_fee_override: input.travelFeeOverride,
      },
      appointments: visitAppointments,
    });
    if ("error" in created) return created;
    let fixedPricesSaved = true;
    if (fixedPriceUpdates.length) {
      const updates = [...new Map(fixedPriceUpdates.map(row => [row.pet_id + ":" + row.service_id, row])).values()];
      try {
        const saved = await admin.from("pet_service_prices").upsert(updates, { onConflict: "pet_id,service_id" });
        fixedPricesSaved = !saved.error;
        if (saved.error) console.error("Booking created, but fixed prices could not be saved:", saved.error.message);
      } catch (error) {
        fixedPricesSaved = false;
        console.error("Booking created, but fixed prices could not be saved:", error);
      }
    }


    const { data: appointmentRows, error: appointmentError } = await admin
      .from("appointments")
      .select(APPOINTMENT_SELECT)
      .eq("visit_id", created.visitId)
      .order("scheduled_start", { ascending: true });
    if (appointmentError || !appointmentRows?.length) {
      console.error(
        "createStaffCustomerBooking reload failed:",
        appointmentError?.message,
      );
      return { error: "server" };
    }
    const appointments = (appointmentRows as AppointmentRow[]).map((row) =>
      mapAppointmentRowToRecord(row),
    );

    const appointment = appointments[0]!;
    try {
      await notifyMerchantVisitCreatedFromAppointments(appointments, {
        customerName: input.firstName,
        replyTo: input.email ?? accountEmail,
      });
    } catch (error) {
      console.error("staff booking merchant notify failed:", error);
    }
    const confirmUrl = siteUrl(customerConfirmPath(confirm.token));
    const petNames = [...new Map(appointments.map((entry) => [entry.petId, entry.petName])).values()];

    let emailed = false;
    let texted = false;
    // The reservation is already committed. Delivery failures must not disguise it as a failed booking.
    try {
    if (input.notifyEmail && input.email && isEmailConfigured()) {
      const email = buildStaffCreatedBookingEmail(appointment, {
        firstName: input.firstName,
        confirmUrl,
        createdAccount,
        requiresProfileCompletion,
        requiresAddress: needsAddress,
        requiresCard,
        requiresPhone,
      }, appointments);
      emailed = isCommunicationAccepted(
        await sendEmail({
          to: input.email,
          subject: email.subject,
          text: email.text,
          html: email.html,
          communication: buildCommunicationContext({
            notificationType: "staff_created_booking",
            recipient: input.email,
            customerId: userId,
            visitId: created.visitId,
            appointmentIds: appointments.map((entry) => entry.id),
            petIds: appointments.map((entry) => entry.petId),
            dedupe: "visit",
          }),
        }),
      );
    }
    } catch (emailError) {
      console.error("staff booking customer email failed:", emailError);
    }
    try {
    if (input.notifySms && input.phone && isSmsConfigured()) {
      texted = isCommunicationAccepted(
        await sendSms({
          to: input.phone,
          body: buildStaffCreatedBookingSms(appointment, confirmUrl, petNames, { firstName: input.firstName, requiresProfileCompletion, requiresAddress: needsAddress, requiresCard, requiresEmail }),
          communication: buildCommunicationContext({
            notificationType: "staff_created_booking",
            recipient: input.phone,
            customerId: userId,
            visitId: created.visitId,
            appointmentIds: appointments.map((entry) => entry.id),
            petIds: appointments.map((entry) => entry.petId),
            dedupe: "visit",
          }),
        }),
      );
    }
    } catch (smsError) {
      console.error("staff booking customer SMS failed:", smsError);
    }

    return {
      booking: {
        mode: "booking",
        appointment,
        customer: {
          id: userId,
          email: input.email ?? accountEmail,
          firstName: input.firstName,
          createdAccount,
        },
        confirmUrl,
        emailed,
        texted,
        fixedPricesSaved,
      },
    };
  } catch (error) {
    console.error("createStaffCustomerBooking failed:", error);
    return { error: "server" };
  }
}
