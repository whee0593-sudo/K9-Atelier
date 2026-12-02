import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ProfileValidationError } from "@/lib/profiles/validation";
import { validateBookingRegisterInput } from "@/lib/booking/register-input";

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Jane",
    lastName: "Miller",
    email: "jane@example.com",
    phone: "5615550123",
    password: "atelier12",
    referralSource: "google",
    ...overrides,
  };
}

describe("validateBookingRegisterInput", () => {
  it("normalizes email and phone", () => {
    const input = validateBookingRegisterInput(validBody());
    assert.equal(input.email, "jane@example.com");
    assert.equal(input.phone, "+15615550123");
    assert.equal(input.firstName, "Jane");
    assert.equal(input.referralSource, "google");
    assert.equal(input.referralName, null);
    assert.equal(Object.hasOwn(input, "householdAllergyStatus"), false);
    assert.equal(Object.hasOwn(input, "householdAllergyDetails"), false);
  });

  it("keeps an optional referrer name", () => {
    const input = validateBookingRegisterInput(
      validBody({
        referralSource: "referral",
        referralName: "  Alex  ",
      }),
    );
    assert.equal(input.referralSource, "referral");
    assert.equal(input.referralName, "Alex");
  });

  it("keeps optional details when the customer selects Other", () => {
    const input = validateBookingRegisterInput(
      validBody({ referralSource: "other", referralName: "  A flyer at the park  " }),
    );
    assert.equal(input.referralSource, "other");
    assert.equal(input.referralName, "A flyer at the park");
  });

  it("allows a missing referral source", () => {
    const input = validateBookingRegisterInput(
      validBody({ referralSource: "" }),
    );
    assert.equal(input.referralSource, null);
    assert.equal(input.referralName, null);
  });

  it("ignores a free-text referral source", () => {
    const input = validateBookingRegisterInput(
      validBody({ referralSource: "A flyer at the park" }),
    );
    assert.equal(input.referralSource, null);
  });

  it("rejects a short password", () => {
    assert.throws(
      () => validateBookingRegisterInput(validBody({ password: "short" })),
      (error: unknown) =>
        error instanceof ProfileValidationError && error.field === "password",
    );
  });

  it("rejects an invalid email", () => {
    assert.throws(
      () => validateBookingRegisterInput(validBody({ email: "not-an-email" })),
      ProfileValidationError,
    );
  });
});
