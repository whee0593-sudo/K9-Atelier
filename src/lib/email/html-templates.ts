import { allergyWarning } from "@/lib/allergies";
import { business, formatDuration, formatPrice } from "@/lib/business";
import { formatChargeMoney } from "@/lib/charges/money";
import {
  buildCustomerCancelConfirmationEmail,
  type CancelFeeStatus,
} from "@/lib/email/cancel-confirmation";
import { buildCustomerRemoveDogConfirmationEmail } from "@/lib/email/remove-dog-confirmation";
import {
  buildCancelFeeFailedEmail,
  type CancelPaymentFailureKind,
} from "@/lib/email/cancel-fee-failed";
import type { AppointmentRecord } from "@/lib/appointments/types";
import { formatAppointmentTimeRange } from "@/lib/appointments/time-label";
import {
  buildCustomerConfirmedEmail,
  buildCustomerLetterEmail,
  buildCustomerSimpleLetterEmail,
  buildCustomerVaccinationApprovedEmail,
  buildStaffNotificationEmail,
  escapeHtml,
  type CustomerLetterDetailRow,
  type StaffNotificationRow,
} from "@/lib/email/layout";
import {
  buildBookingConfirmationEmail,
  type BookingConfirmationDetails,
} from "@/lib/notifications";
import { siteUrl } from "@/lib/email/site-url";
import { confirmationEstimateLabel } from "@/lib/booking-price";
import { allBookableServices, getAddOnService } from "@/lib/services";

type CustomerContact = {
  email: string;
  name?: string | null;
  firstName?: string | null;
};

export function formatAppointmentDateLabel(date: string) {
  const parsed = new Date(date.includes("T") ? date : `${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function formatAppointmentAddress(appointment: AppointmentRecord) {
  return `${appointment.addressStreet}, ${appointment.addressCity}, ${appointment.addressState} ${appointment.addressZip}`;
}

function appointmentDurationLabel(appointment: AppointmentRecord) {
  const service = allBookableServices().find(
    (entry) => entry.id === appointment.serviceId,
  );
  if (!service) return "—";
  if (service.durationNote) return service.durationNote;
  if (service.tiers?.length) {
    const tier = service.tiers[0];
    return formatDuration(tier.durationMin ?? 0, tier.durationMax);
  }
  if (service.durationMin != null) {
    return formatDuration(service.durationMin, service.durationMax);
  }
  return "—";
}

function confirmedAppointmentDetailRows(
  appointment: AppointmentRecord,
): CustomerLetterDetailRow[] {
  return [
    {
      label: "Date",
      value: formatAppointmentDateLabel(appointment.appointmentDate),
    },
    { label: "Estimated Arrival Time", value: appointment.appointmentTime },
    { label: "Service", value: appointment.serviceName },
    { label: "Location", value: formatAppointmentAddress(appointment) },
    {
      label: "Estimated duration",
      value: appointmentDurationLabel(appointment),
    },
    {
      label: "Estimated total",
      value:
        appointment.estimatedTotal == null
          ? "—"
          : confirmationEstimateLabel(
              appointment.serviceId,
              appointment.estimatedTotal,
              appointment.travelFee,
            ) ?? formatPrice(appointment.estimatedTotal),
    },
  ];
}

export function appointmentDetailRows(
  appointment: AppointmentRecord,
): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    [
      "Pet",
      `${appointment.petName}${appointment.petBreed ? ` (${appointment.petBreed})` : ""}`,
    ],
    ["Service", appointment.serviceName],
    ["Date", formatAppointmentDateLabel(appointment.appointmentDate)],
    ["Time", appointment.appointmentTime],
    ["Address", formatAppointmentAddress(appointment)],
    [
      "Travel",
      `${appointment.travelDistanceMiles} mi · ${
        appointment.travelFee === 0
          ? "Complimentary"
          : formatPrice(appointment.travelFee)
      }`,
    ],
  ];

  if (appointment.estimatedTotal != null) {
    rows.push([
      "Estimated Total",
      confirmationEstimateLabel(
        appointment.serviceId,
        appointment.estimatedTotal,
        appointment.travelFee,
      ) ?? `From ${formatPrice(appointment.estimatedTotal)}`,
    ]);
  }

  if (appointment.vaccinationStatusAtBooking === "needs_review") {
    rows.push(["Vaccination", "Pending staff review at time of booking"]);
  }

  return rows;
}

export function appointmentPlainDetails(appointment: AppointmentRecord) {
  return appointmentDetailRows(appointment)
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");
}

export function bookingDetailsFromAppointment(
  appointment: AppointmentRecord,
  customer: CustomerContact,
): BookingConfirmationDetails {
  return {
    customerName: customer.name ?? undefined,
    petName: appointment.petName,
    serviceName: appointment.serviceName,
    dateLabel: formatAppointmentDateLabel(appointment.appointmentDate),
    timeLabel: appointment.appointmentTime,
    addressLabel: formatAppointmentAddress(appointment),
    priceLabel:
      appointment.estimatedTotal != null
        ? confirmationEstimateLabel(
            appointment.serviceId,
            appointment.estimatedTotal,
            appointment.travelFee,
          ) ?? formatPrice(appointment.estimatedTotal)
        : undefined,
    durationLabel: appointmentDurationLabel(appointment),
    isNewClient: false,
  };
}

export function buildStaffNewAppointmentEmail(
  appointment: AppointmentRecord,
  customer: CustomerContact,
) {
  const pendingReview = appointment.status === "pending_confirmation";
  const vaccinationPending =
    appointment.vaccinationStatusAtBooking === "needs_review";
  const subject = pendingReview
    ? vaccinationPending
      ? "Vaccination Review Required"
      : "Appointment Awaiting Confirmation"
    : "New Appointment Confirmed";
  const introLine = pendingReview
    ? vaccinationPending
      ? "A new appointment is awaiting vaccination review."
      : "A new appointment is awaiting confirmation."
    : "A new appointment has been confirmed.";
  const ctaLabel = pendingReview ? "REVIEW APPOINTMENT" : "VIEW APPOINTMENT";

  const customerLabel = customer.name
    ? `${customer.name} (${customer.email})`
    : customer.email;
  const petLabel = `${appointment.petName}${
    appointment.petBreed ? ` (${appointment.petBreed})` : ""
  }`;
  const travelLabel = `${appointment.travelDistanceMiles} mi · ${
    appointment.travelFee === 0
      ? "Complimentary"
      : formatPrice(appointment.travelFee)
  }`;
  const totalLabel =
    appointment.estimatedTotal != null
      ? confirmationEstimateLabel(
          appointment.serviceId,
          appointment.estimatedTotal,
          appointment.travelFee,
        ) ?? formatPrice(appointment.estimatedTotal)
      : "—";

  const allergy = allergyWarning(appointment.allergySnapshot ?? null);
  const allergyBanner = allergy
    ? `<p style="margin:0 0 12px; font-size:18px; font-weight:700; letter-spacing:0.04em; color:#9B1C1C;">${escapeHtml(allergy.banner)}</p>
<p style="margin:0 0 6px; font-size:13px; font-weight:700; letter-spacing:0.04em; color:#9B1C1C;">ALLERGIES &amp; SENSITIVITIES</p>
<p style="margin:0 0 16px; font-size:14px; font-weight:700; line-height:1.6; color:#9B1C1C; white-space:pre-wrap;">${escapeHtml(allergy.lines.join("\n"))}</p>`
    : "";
  const rows: StaffNotificationRow[] = [
    { label: "Customer", value: customerLabel },
    { label: "Pet", value: petLabel },
    { label: "Service", value: appointment.serviceName },
    {
      label: "Date & Time",
      value: `${formatAppointmentDateLabel(appointment.appointmentDate)} · ${appointment.appointmentTime}`,
    },
    { label: "Address", value: formatAppointmentAddress(appointment) },
    { label: "Travel", value: travelLabel },
    { label: "Estimated Total", value: totalLabel },
  ];

  if (pendingReview && vaccinationPending) {
    rows.push({
      label: "Vaccination",
      value: "Pending staff review",
      valueColor: "#B08D57",
    });
  }

  const introHtml = `${allergyBanner}<p style="margin:0 0 16px; font-size:15px;">${introLine}</p>`;

  const text = [
    ...(allergy
      ? [allergy.banner, "", "ALLERGIES & SENSITIVITIES", ...allergy.lines, ""]
      : []),
    introLine,
    "",
    `Customer: ${customerLabel}`,
    "",
    appointmentPlainDetails(appointment),
    "",
    `${pendingReview ? "Review" : "View"} appointment: ${siteUrl("/admin/appointments")}`,
  ].join("\n");

  return buildStaffNotificationEmail(
    {
      subject,
      introHtml,
      rows,
      cta: {
        href: siteUrl("/admin/appointments"),
        label: ctaLabel,
      },
    },
    text,
  );
}

function customerAppointmentDetailRows(
  appointment: AppointmentRecord,
): CustomerLetterDetailRow[] {
  const petValue = appointment.petBreed
    ? `${appointment.petName}, ${appointment.petBreed}`
    : appointment.petName;
  const travelLabel = appointment.travelFee === 0
    ? "Complimentary"
    : `${appointment.travelDistanceMiles} mi · ${formatPrice(appointment.travelFee)}`;

  return [
    { label: "Pet", value: petValue },
    { label: "Service", value: appointment.serviceName },
    {
      label: "Date",
      value: formatAppointmentDateLabel(appointment.appointmentDate),
    },
    { label: "Time", value: appointment.appointmentTime },
    { label: "Address", value: formatAppointmentAddress(appointment) },
    { label: "Travel", value: travelLabel },
    {
      label: "Estimated total",
      value:
        appointment.estimatedTotal == null
          ? "—"
          : confirmationEstimateLabel(
              appointment.serviceId,
              appointment.estimatedTotal,
              appointment.travelFee,
            ) ?? formatPrice(appointment.estimatedTotal),
    },
  ];
}

export function buildCustomerAppointmentSubmittedEmail(
  appointment: AppointmentRecord,
  customer: CustomerContact,
) {
  const subject = "Appointment Received";
  const greetingName = customer.name ?? "Client";
  const introParagraph =
    "We have received your appointment request. Your selected appointment is pending confirmation, and we will notify you once it has been confirmed.";
  const estimateDisclaimer =
    "An estimate, subject to coat condition and temperament on the day.";
  const closingParagraph =
    "Thank you for your patience while we complete this review.";

  const text = [
    `Dear ${greetingName},`,
    "",
    introParagraph,
    "",
    ...customerAppointmentDetailRows(appointment).map(
      ({ label, value }) => `${label}: ${value}`,
    ),
    "",
    estimateDisclaimer,
    "",
    closingParagraph,
    "",
    `View bookings: ${siteUrl("/account/bookings")}`,
  ].join("\n");

  return buildCustomerLetterEmail(
    {
      subject,
      greetingName,
      introParagraph,
      detailRows: customerAppointmentDetailRows(appointment),
      estimateNote: estimateDisclaimer,
      closingParagraph,
      cta: {
        href: siteUrl("/account/bookings"),
        label: "VIEW BOOKINGS",
      },
    },
    text,
  );
}

export function buildCustomerAppointmentDeclinedEmail(
  _appointment: AppointmentRecord,
  customer: CustomerContact,
) {
  const subject = "Regarding Your Appointment";
  const greetingName = customer.name ?? "Client";
  const openingParagraph =
    "Unfortunately, we’re unable to confirm your selected appointment.";
  const guidanceParagraph =
    "You may select another available date through our booking page, or contact us if you would like assistance.";

  const text = [
    `Dear ${greetingName},`,
    "",
    openingParagraph,
    "",
    guidanceParagraph,
    "",
    `Book an appointment: ${siteUrl("/book")}`,
  ].join("\n");

  return buildCustomerSimpleLetterEmail(
    {
      subject,
      greetingName,
      bodyParagraphs: [openingParagraph, guidanceParagraph],
      cta: {
        href: siteUrl("/book"),
        label: "BOOK AN APPOINTMENT",
      },
    },
    text,
  );
}

export function buildCustomerAppointmentStaffCancelledEmail(
  appointment: AppointmentRecord,
  customer: CustomerContact,
) {
  const petName = appointment.petName;
  const date = new Date(`${appointment.appointmentDate.slice(0, 10)}T12:00:00`);
  const shortDate = Number.isNaN(date.getTime())
    ? appointment.appointmentDate
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const subject = `${petName}’s Grooming Appointment on ${shortDate} Has Been Canceled`;
  const greetingName = customer.firstName?.trim() || customer.name?.trim().split(/\s+/)[0] || "there";
  const dateLabel = formatAppointmentDateLabel(appointment.appointmentDate);
  const time = formatAppointmentTimeRange(appointment.appointmentTime) ?? appointment.appointmentTime;
  const [start, end] = time.split("–");
  const timePhrase = end
    ? `, from ${start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start} to ${end}`
    : `, at ${time}`;
  const sentencePetName = petName.charAt(0).toUpperCase() + petName.slice(1);
  const cancelledParagraph = `${sentencePetName}’s grooming appointment on ${dateLabel}${timePhrase} has been canceled.`;
  const guidanceParagraph =
    `We’d be happy to help you find another time for ${petName}. You can book a new appointment below or contact us for help.`;

  const text = [
    `Hi ${greetingName},`,
    "",
    cancelledParagraph,
    "",
    guidanceParagraph,
    "",
    "Warmly,",
    "The K9 Atelier Team",
    "",
    `Book a New Appointment: ${siteUrl("/book")}`,
  ].join("\n");

  return buildCustomerSimpleLetterEmail(
    {
      subject,
      greetingName,
      salutation: "Hi",
      bodyParagraphs: [cancelledParagraph, guidanceParagraph],
      signOff: ["Warmly,", "The K9 Atelier Team"],
      cta: {
        href: siteUrl("/book"),
        label: "Book a New Appointment",
      },
    },
    text,
  );
}

export function buildCustomerAppointmentConfirmedEmail(
  appointment: AppointmentRecord,
  customer: CustomerContact,
) {
  const details = bookingDetailsFromAppointment(appointment, customer);
  const { subject, body: text } = buildBookingConfirmationEmail(details);
  const greetingName = customer.name ?? "Client";
  const estimateDisclaimer =
    "This estimate is based on your dog's typical size and coat. Final pricing may vary depending on coat condition, matting, and temperament.";

  return buildCustomerConfirmedEmail(
    {
      subject,
      greetingName,
      petName: appointment.petName,
      detailRows: confirmedAppointmentDetailRows(appointment),
      estimateNote: estimateDisclaimer,
    },
    text,
  );
}

type VaccinationMailContext = {
  petName: string;
  customerEmail: string;
  customerName?: string | null;
  expirationDate?: string | null;
};

function formatExpirationDate(value: string | null | undefined) {
  if (!value) return null;
  const parsed = new Date(value.includes("T") ? value : `${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function buildVaccinationVerifiedEmail(context: VaccinationMailContext) {
  const subject = `${context.petName}'s vaccination record is approved`;
  const expiration = formatExpirationDate(context.expirationDate);
  const greetingName = context.customerName ?? "Client";
  const closingParagraph = `This record has been saved to ${context.petName}'s profile.`;

  const text = [
    `Dear ${greetingName},`,
    "",
    `${context.petName}'s vaccination record has been reviewed and approved.`,
    "",
    `Expiration on file: ${expiration ?? "—"}`,
    "",
    closingParagraph,
    "",
    `Book an appointment: ${siteUrl("/book")}`,
    `Your account: ${siteUrl("/account/pets")}`,
  ].join("\n");

  return buildCustomerVaccinationApprovedEmail(
    {
      subject,
      greetingName,
      petName: context.petName,
      expirationLabel: expiration ?? "—",
      closingParagraph,
      bookUrl: siteUrl("/book"),
      accountUrl: siteUrl("/account/pets"),
    },
    text,
  );
}

function joinPetNames(names: string[]) {
  if (names.length === 0) return "your pet";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function policyFeeSentence(fee: number) {
  if (fee <= 0) return null;
  return `A policy fee of ${formatChargeMoney(fee)} was charged to the card on file.`;
}

function changeDetailRows(
  appointment: AppointmentRecord,
  petNames: string[],
  serviceLabels: string[] = [],
): CustomerLetterDetailRow[] {
  const rows = customerAppointmentDetailRows(appointment);
  if (petNames.length < 2) return rows;
  return rows.map((row) => {
    if (row.label === "Pet") return { ...row, value: joinPetNames(petNames) };
    if (row.label === "Service" && serviceLabels.length > 1) {
      return { ...row, value: serviceLabels.join("; ") };
    }
    return row;
  });
}

export type AppointmentChangeEmailInput = {
  appointment: AppointmentRecord;
  customer: CustomerContact;
  petNames?: string[];
  serviceLabels?: string[];
  remainingAppointments?: AppointmentRecord[];
  remainingUpdated?: boolean;
  manageAppointmentId?: string | null;
  fee?: number;
  feeStatus?: CancelFeeStatus;
  cardBrand?: string | null;
  cardLast4?: string | null;
  paymentFailureKind?: CancelPaymentFailureKind | null;
  willAutoRetry?: boolean;
  paymentUpdateUrl?: string | null;
};

export function buildCustomerRescheduleEmail({
  appointment,
  customer,
  petNames,
  serviceLabels,
  fee = 0,
}: AppointmentChangeEmailInput) {
  const names = petNames?.length ? petNames : [appointment.petName];
  const pets = joinPetNames(names);
  const subject = `Your K9 Atelier appointment has been rescheduled`;
  const greetingName = customer.name ?? "Client";
  const introParagraph = `We've updated ${pets}'s appointment to the new date and time below.`;
  const estimateNote =
    policyFeeSentence(fee) ??
    "No policy fee was charged for this change.";
  const closingParagraph =
    "If you need to make another change, you can manage the visit from your booking history.";
  const detailRows = changeDetailRows(appointment, names, serviceLabels);

  const text = [
    `Dear ${greetingName},`,
    "",
    introParagraph,
    "",
    ...detailRows.map(({ label, value }) => `${label}: ${value}`),
    "",
    estimateNote,
    "",
    closingParagraph,
    "",
    `View bookings: ${siteUrl("/account/appointments")}`,
  ].join("\n");

  return buildCustomerLetterEmail(
    {
      subject,
      greetingName,
      introParagraph,
      detailRows,
      estimateNote,
      closingParagraph,
      cta: {
        href: siteUrl("/account/appointments"),
        label: "VIEW BOOKINGS",
      },
    },
    text,
  );
}

export function buildCustomerCancelEmail({
  appointment,
  customer,
  petNames,
  fee = 0,
  feeStatus,
  cardBrand,
  cardLast4,
  paymentFailureKind,
  willAutoRetry,
  paymentUpdateUrl,
}: AppointmentChangeEmailInput) {
  const contact = {
    email: customer.email,
    name: customer.name ?? null,
    firstName: customer.firstName,
  };
  if (feeStatus === "failed") {
    return buildCancelFeeFailedEmail({
      appointment,
      customer: contact,
      petNames,
      fee,
      feeStatus,
      paymentFailureKind,
      willAutoRetry,
      paymentUpdateUrl,
    });
  }
  return buildCustomerCancelConfirmationEmail({
    appointment,
    customer: contact,
    petNames,
    fee,
    feeStatus,
    cardBrand,
    cardLast4,
  });
}

export function buildCustomerRemoveDogEmail({
  appointment,
  customer,
  remainingAppointments,
  remainingUpdated,
  manageAppointmentId,
  fee = 0,
  feeStatus,
  cardBrand,
  cardLast4,
}: AppointmentChangeEmailInput) {
  return buildCustomerRemoveDogConfirmationEmail({
    appointment,
    customer: {
      email: customer.email,
      name: customer.name ?? null,
      firstName: customer.firstName,
    },
    remainingAppointments,
    remainingUpdated,
    manageAppointmentId,
    fee,
    feeStatus,
    cardBrand,
    cardLast4,
  });
}

export function buildCustomerAddDogEmail({
  appointment,
  customer,
}: AppointmentChangeEmailInput) {
  const dateLabel = formatAppointmentDateLabel(appointment.appointmentDate);
  const subject = `We received your request to add ${appointment.petName}`;
  const greetingName = customer.name ?? "Client";
  const introParagraph = `We've received your request to add ${appointment.petName} to the visit on ${dateLabel}. We'll review the day's schedule and text you once the change has been confirmed.`;
  const estimateNote =
    "Adding another pet is subject to availability and is not confirmed automatically.";
  const serviceLabels = [
    appointment.serviceName,
    ...appointment.addOnIds.map((id) => {
      const name = getAddOnService(id)?.name ?? id;
      const option = appointment.addOnOptions[id];
      return option ? `${name} (${option})` : name;
    }),
  ];
  const detailRows = customerAppointmentDetailRows(appointment).map((row) =>
    row.label === "Service" ? { ...row, value: serviceLabels.join(" + ") } : row,
  );

  const text = [
    `Dear ${greetingName},`,
    "",
    introParagraph,
    "",
    ...detailRows.map(({ label, value }) => `${label}: ${value}`),
    "",
    estimateNote,
    "",
    `View bookings: ${siteUrl("/account/appointments")}`,
  ].join("\n");

  return buildCustomerLetterEmail(
    {
      subject,
      greetingName,
      introParagraph,
      detailRows,
      estimateNote,
      closingParagraph: "",
      cta: {
        href: siteUrl("/account/appointments"),
        label: "VIEW BOOKINGS",
      },
    },
    text,
  );
}

export function buildVaccinationRejectedEmail(context: VaccinationMailContext) {
  const subject = `Update on ${context.petName}'s vaccination record`;
  const greetingName = context.customerName ?? "Client";
  const reviewParagraph = `Upon review, ${context.petName}'s vaccination record needs to be updated. You can still book, and we can help update their profile.`;
  const followUpParagraph =
    "Please reply to this email should you have any questions.";

  const text = [
    `Dear ${greetingName},`,
    "",
    reviewParagraph,
    "",
    followUpParagraph,
    "",
    `Upload record: ${siteUrl("/account/pets")}`,
  ].join("\n");

  return buildCustomerSimpleLetterEmail(
    {
      subject,
      greetingName,
      bodyParagraphs: [reviewParagraph, followUpParagraph],
      cta: {
        href: siteUrl("/account/pets"),
        label: "UPLOAD RECORD",
      },
    },
    text,
  );
}
