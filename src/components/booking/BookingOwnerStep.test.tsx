import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("BookingOwnerStep referral source", () => {
  const source = readFileSync(new URL("./BookingOwnerStep.tsx", import.meta.url), "utf8");

  it("asks new customers how they heard about K9 Atelier near continue", () => {
    assert.match(source, /How did you hear about K9 Atelier\?/);
    assert.match(source, /We&apos;d love to know how you found us\./);
    assert.match(source, /Who referred you\?/);
    assert.match(source, /Name \(optional\)/);
    assert.match(source, /aria-describedby="booking-referral-name-hint"[\s\S]*id="booking-referral-name-hint"[^>]*text-taupe[^>]*>\s*Share their name so we can thank them for recommending us\./);
    assert.match(source, /REFERRAL_SOURCE_OPTIONS/);
    assert.match(source, /\{!loggedIn \? \(/);
    assert.match(source, /referralSource/);
  });

  it("omits allergy fields from the form and account writes", () => {
    assert.doesNotMatch(source, /AllergyFields|householdAllergy|household_allergy/);
    assert.match(source, /type="submit"[\s\S]*"Create Account & Continue"/);
  });

  it("does not put the question on the password field block", () => {
    const passwordIdx = source.indexOf("Create a login password");
    const referralIdx = source.indexOf("How did you hear about K9 Atelier?");
    assert.ok(passwordIdx > 0);
    assert.ok(referralIdx > passwordIdx);
  });
});

describe("BookingOwnerStep account creation", () => {
  const source = readFileSync(new URL("./BookingOwnerStep.tsx", import.meta.url), "utf8");

  it("requires the contact and password fields together before entering payment", () => {
    const form = source.split("void handleContinue(event)")[1];
    assert.ok(form);
    for (const autocomplete of ["given-name", "family-name", "email", "tel", "new-password"]) {
      assert.match(form, new RegExp(`autoComplete="${autocomplete}"(?:(?!/>)[\\s\\S])*required`));
    }
    const sessionCheck = source.indexOf("!auth.session", source.indexOf('fetch("/api/booking/register"'));
    assert.ok(sessionCheck > 0 && sessionCheck < source.indexOf("onComplete({"));
  });
});
