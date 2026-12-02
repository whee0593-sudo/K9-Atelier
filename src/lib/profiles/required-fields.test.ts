import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  AppointmentValidationError,
  validateCreateAppointmentInput,
} from "@/lib/appointments/validation";
import { CUSTOM_CREATIVE_DESIGN_GUEST_MESSAGE } from "@/lib/services";
import { getUpcomingBookableDates } from "@/lib/booking-slots";
import {
  formatMissingProfileFieldsMessage,
  missingCustomerProfileFieldLabels,
  ProfileValidationError,
  validateProfileWriteInput,
  validateStaffCustomerCreateInput,
  validateStaffProfileWriteInput,
} from "@/lib/profiles/validation";

function validAppointmentBody(overrides: Record<string, unknown> = {}) {
  const appointmentDate =
    getUpcomingBookableDates(2)[1]?.value ?? "2026-09-18";
  return {
    petId: "11111111-1111-4111-8111-111111111111",
    serviceId: "signature-bath-care",
    serviceName: "Signature Bath & Care",
    addOnIds: [],
    addOnOptions: {},
    address: {
      street: "100 Olive Ave",
      city: "West Palm Beach",
      state: "FL",
      zip: "33401",
    },
    travelDistanceMiles: 4,
    travelFee: 0,
    appointmentDate,
    appointmentTime: "10–11 AM",
    slotStartMinutes: 600,
    addressLat: 26.7153,
    addressLon: -80.0534,
    estimatedTotal: 95,
    paymentMethodId: "22222222-2222-4222-8222-222222222222",
    idempotencyKey: "33333333-3333-4333-8333-333333333333",
    customerPhone: "5613466778",
    customerFirstName: "Tia",
    customerLastName: "Francavilla",
    smsConsent: true,
    photoMarketingConsent: true,
    servicePoliciesConsent: true,
    ...overrides,
  };
}

describe("required customer profile fields", () => {
  it("lists every blank required column", () => {
    assert.deepEqual(
      missingCustomerProfileFieldLabels({
        firstName: "",
        lastName: "   ",
        email: "tiafrancavilla@gmail.com",
        phone: "+15613466778",
      }),
      ["First Name", "Last Name"],
    );
  });

  it("names the missing columns when a profile cannot be saved", () => {
    assert.equal(
      formatMissingProfileFieldsMessage(["First Name", "Last Name"]),
      "This profile cannot be saved until you complete: First Name, Last Name.",
    );
    assert.equal(
      formatMissingProfileFieldsMessage(["First Name", "Last Name"], "staff"),
      "Complete these fields to save this customer file: First Name, Last Name.",
    );
  });

  it("rejects a profile write that omits first and last name", () => {
    assert.throws(
      () =>
        validateProfileWriteInput({
          firstName: "",
          lastName: "",
          phone: "+15613466778",
        }),
      (error: unknown) =>
        error instanceof ProfileValidationError &&
        error.message ===
          "This profile cannot be saved until you complete: First Name, Last Name.",
    );
  });

  it("accepts a complete required profile", () => {
    const input = validateProfileWriteInput({
      firstName: "Tia",
      lastName: "Francavilla",
      phone: "5613466778",
    });
    assert.equal(input.firstName, "Tia");
    assert.equal(input.lastName, "Francavilla");
    assert.equal(input.phone, "+15613466778");
  });

  it("rejects a booking that omits first and last name", () => {
    assert.throws(
      () =>
        validateCreateAppointmentInput(
          validAppointmentBody({
            customerFirstName: "  ",
            customerLastName: "",
          }),
        ),
      (error: unknown) =>
        error instanceof AppointmentValidationError &&
        error.message === "First Name is required.",
    );
  });

  it("accepts a booking that includes first and last name", () => {
    const input = validateCreateAppointmentInput(validAppointmentBody());
    assert.equal(input.customerFirstName, "Tia");
    assert.equal(input.customerLastName, "Francavilla");
  });

  it("keeps custom creative design off the guest booking", () => {
    assert.throws(
      () =>
        validateCreateAppointmentInput(
          validAppointmentBody({
            serviceId: "signature-bath-care",
            addOnIds: ["creative-accent-coloring"],
            addOnOptions: {
              "creative-accent-coloring": "Custom Creative Design",
            },
          }),
        ),
      (error: unknown) =>
        error instanceof AppointmentValidationError &&
        error.message === CUSTOM_CREATIVE_DESIGN_GUEST_MESSAGE,
    );
  });

  it("does not require an arrival window or marketing consent to book", () => {
    const input = validateCreateAppointmentInput(
      validAppointmentBody({
        appointmentTime: null,
        smsConsent: false,
        photoMarketingConsent: false,
        servicePoliciesConsent: false,
      }),
    );
    assert.equal(input.appointmentTime, "");
    assert.equal(input.slotStartMinutes, 600);
    assert.equal(input.paymentMethodId, "22222222-2222-4222-8222-222222222222");
  });

  it("saves staff edits to a customer file with the admin client", () => {
    const source = readFileSync(
      new URL("./service.ts", import.meta.url),
      "utf8",
    );
    assert.match(source, /export async function updateStaffCustomerProfile/);
    assert.match(source, /createAdminClient\(\)/);
    assert.match(source, /auth\.admin\.updateUserById/);
    assert.doesNotMatch(
      source,
      /updateStaffCustomerProfile[\s\S]*createAuthenticatedSupabaseClient/,
    );
  });

  it("requires a valid email when staff save a customer file", () => {
    assert.throws(
      () =>
        validateStaffProfileWriteInput({
          firstName: "Tia",
          lastName: "Francavilla",
          phone: "5613466778",
          email: "not-an-email",
        }),
      (error: unknown) =>
        error instanceof ProfileValidationError &&
        error.message === "Please enter a valid email address.",
    );
    const input = validateStaffProfileWriteInput({
      firstName: "Tia",
      lastName: "Francavilla",
      phone: "5613466778",
      email: "tiafrancavilla@gmail.com",
    });
    assert.equal(input.email, "tiafrancavilla@gmail.com");
  });

  it("lets staff create a customer file with every field left blank", () => {
    const input = validateStaffCustomerCreateInput({});
    assert.equal(input.email, null);
    assert.equal(input.firstName, null);
    assert.equal(input.lastName, null);
    assert.equal(input.phone, null);
    assert.equal(input.password, null);
    assert.equal(input.address, null);
    assert.equal(input.pet, null);
  });

  it("keeps a blank address off the customer file", () => {
    const input = validateStaffCustomerCreateInput({
      address: { street: "  ", city: "", state: "", zip: "" },
    });
    assert.equal(input.address, null);
  });

  it("accepts a complete address when staff create a customer file", () => {
    const input = validateStaffCustomerCreateInput({
      address: {
        street: " 100 Olive Ave ",
        city: "West Palm Beach",
        state: "FL",
        zip: "33401",
      },
    });
    assert.deepEqual(input.address, {
      street: "100 Olive Ave",
      city: "West Palm Beach",
      state: "FL",
      zip: "33401",
    });
  });

  it("rejects a partial address when staff create a customer file", () => {
    assert.throws(
      () =>
        validateStaffCustomerCreateInput({
          address: { street: "100 Olive Ave", city: "", state: "FL", zip: "33401" },
        }),
      (error: unknown) =>
        error instanceof ProfileValidationError &&
        error.message === "City is required.",
    );
  });

  it("keeps a dog profile with a name and required grooming preferences", () => {
    const input = validateStaffCustomerCreateInput({
      pet: { name: "Milo", groomingSchedule: { frequency: 4, weekdays: ["any"], time: "either" } },
    });
    assert.equal(input.pet?.name, "Milo");
    assert.equal(input.pet?.breed, "");
    assert.equal(input.pet?.weightLbs, null);
  });

  it("exposes staff APIs for every persisted guest account surface", () => {
    const staffService = readFileSync(
      new URL("../profiles/staff-service.ts", import.meta.url),
      "utf8",
    );
    assert.match(staffService, /export async function createStaffCustomer/);
    assert.match(staffService, /addStaffCustomerServiceAddress/);
    assert.match(staffService, /export async function createStaffPet/);
    assert.match(staffService, /export async function archiveStaffPet/);
    assert.match(staffService, /export async function setStaffCustomerPassword/);
    const payments = readFileSync(
      new URL("../payments/service.ts", import.meta.url),
      "utf8",
    );
    assert.match(payments, /export async function deleteStaffCustomerPaymentMethod/);
    const vaccinations = readFileSync(
      new URL("../vaccinations/service.ts", import.meta.url),
      "utf8",
    );
    assert.match(vaccinations, /export async function uploadStaffPetVaccination/);
  });
});
