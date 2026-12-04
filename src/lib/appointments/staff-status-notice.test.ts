import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveStaffStatusNoticeKind, staffConfirmationEventKey } from "@/lib/appointments/staff-status-notice";
import type { AppointmentRecord } from "@/lib/appointments/types";
import { buildCustomerAppointmentStaffCancelledEmail } from "@/lib/email/html-templates";
import {
  buildAppointmentCustomerCancelledSms,
  buildAppointmentStaffCancelledSms,
} from "@/lib/notifications";

const appointment = {
  id: "11111111-1111-4111-8111-111111111111",
  customerId: "22222222-2222-4222-8222-222222222222",
  petId: "33333333-3333-4333-8333-333333333333",
  petName: "Bella",
  petBreed: "Poodle",
  serviceId: "signature-bath",
  serviceName: "Signature Bath & Care",
  addOnIds: [],
  addOnOptions: {},
  addressStreet: "1 Ocean Ave",
  addressCity: "Palm Beach",
  addressState: "FL",
  addressZip: "33480",
  travelDistanceMiles: 2,
  travelFee: 0,
  appointmentDate: "2026-08-18",
  appointmentTime: "10:00 AM",
  scheduledStart: null,
  timePreference: "morning",
  timezone: "America/New_York",
  estimatedTotal: 95,
  newClientDeposit: 0,
  vaccinationStatusAtBooking: "current",
  status: "cancelled",
  confirmedAt: "2026-08-01T12:00:00.000Z",
  customerConfirmedAt: null,
  createdAt: "2026-08-01T12:00:00.000Z",
} as AppointmentRecord;

describe("staff status notice routing", () => {
  it("gives accepted add-dog requests a stable confirmation identity distinct from the original visit", () => {
    assert.equal(staffConfirmationEventKey(appointment), "staff_confirmed");
    const added = { ...appointment, customerAddDogRequest: true };
    assert.equal(staffConfirmationEventKey(added), `staff_confirmed:add-dog:${appointment.id}`);
    assert.equal(staffConfirmationEventKey({...added,id:"another-addition"}), "staff_confirmed:add-dog:another-addition");
  });
  it("sends confirmation when staff confirms a pending appointment", () => {
    assert.equal(
      resolveStaffStatusNoticeKind("confirmed", "pending_confirmation"),
      "confirmed",
    );
  });

  it("sends decline notice when staff declines a pending appointment", () => {
    assert.equal(
      resolveStaffStatusNoticeKind("cancelled", "pending_confirmation"),
      "declined",
    );
  });

  it("sends staff cancellation when a confirmed appointment is cancelled", () => {
    assert.equal(
      resolveStaffStatusNoticeKind("cancelled", "confirmed"),
      "staff_cancelled",
    );
  });
});

describe("staff cancelled customer notices", () => {
  it("builds a cancellation email that is not a decline notice", () => {
    const email = buildCustomerAppointmentStaffCancelledEmail({
      ...appointment,
      petName: "yoyo",
      appointmentDate: "2026-12-23",
      appointmentTime: "11:00–11:53 AM",
    }, {
      email: "client@example.com",
      name: "Jane Client",
    });

    assert.equal(email.subject, "yoyo’s Grooming Appointment on Dec 23 Has Been Canceled");
    assert.match(email.text, /^Hi Jane,/);
    assert.match(email.text, /Yoyo’s grooming appointment on Wednesday, December 23, 2026, from 11:00 to 11:53 AM has been canceled\./);
    assert.match(email.text, /Warmly,\nThe K9 Atelier Team/);
    assert.match(email.html, /Hi Jane,/);
    assert.match(email.html, /Warmly,<br>The K9 Atelier Team/);
    assert.match(email.html, /Book a New Appointment/);
    assert.equal(email.text.includes("unable to confirm"), false);
    assert.equal(email.text.toLowerCase().includes("declined"), false);
    assert.equal(email.text.toLowerCase().includes("vaccination review"), false);
  });

  it("builds a concise staff-cancellation SMS", () => {
    const body = buildAppointmentStaffCancelledSms({
      customerName: "Jane",
      petName: "Bella",
      serviceName: "Signature Bath & Care",
      dateLabel: "Tuesday, August 18, 2026",
      timeLabel: "10:00 AM",
    });

    assert.equal(
      body,
      "K9 Atelier: Hi Jane, Bella's appointment on Tuesday, August 18, 2026 10:00AM has been canceled. You may book another available date with your account on www.k9atelier.com, or reply for assistance. Reply STOP to opt out.",
    );
  });

  it("uses the start of the original appointment in the customer cancellation SMS", () => {
    const body = buildAppointmentCustomerCancelledSms({
      petName: "yoyo",
      serviceName: "Signature Bath & Care",
      dateLabel: "Wednesday, December 23, 2026",
      timeLabel: "11:00–11:53 AM",
    });

    assert.equal(
      body,
      "K9 Atelier: This is to confirm that Yoyo’s grooming appointment on Wednesday, December 23, 2026, 11:00AM has been canceled. Hope to see you again soon! Reply STOP to opt out.",
    );
  });
});
