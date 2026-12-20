import assert from "node:assert/strict";
import { test } from "node:test";
import { birthdayOccursOn, lifecycleCandidates, buildLifecycleCopy, reminderKey, vaccineDueNote, type ReminderPet, type ReminderProfile } from "./lifecycle";

const owner: ReminderProfile = { id: "owner", first_name: "Jane", email: "jane@example.com", phone: "+15615550100", birthday: "1990-12-02" };
const pet: ReminderPet = { id: "pet", customer_id: owner.id, name: "Bella", date_of_birth: "2020-12-16", rabies_status: "current", rabies_expiration_date: "2026-12-16" };

test("pet birthdays and vaccines are one month ahead and owner birthdays are today", () => {
  const due = lifecycleCandidates([owner], [pet], "2026-12-02");
  assert.deepEqual(due.map((r) => r.type), ["owner_birthday"]);
  const upcoming = lifecycleCandidates([owner], [pet], "2026-11-16");
  assert.deepEqual(upcoming.map(r => r.type), ["pet_birthday", "vaccination_due"]);
  const copy = buildLifecycleCopy(upcoming[1]);
  assert.match(copy.sms, /December 16, 2026/);
  assert.match(copy.email.text, /December 16, 2026/);
  assert.equal(lifecycleCandidates([owner], [pet], "2026-12-03").length, 0);
});
test("vaccine reminders cover month ends and year rollover without duplicates", () => {
  const dates = (expiry: string, today: string) =>
    lifecycleCandidates([owner], [{ ...pet, date_of_birth: null, rabies_expiration_date: expiry }], today).map(r => r.eventDate);
  assert.deepEqual(dates("2027-03-31", "2027-02-28"), ["2027-03-31"]);
  assert.deepEqual(dates("2028-03-31", "2028-02-29"), ["2028-03-31"]);
  assert.deepEqual(dates("2027-02-28", "2027-01-31"), []);
  assert.deepEqual(dates("2027-01-04", "2026-12-04"), ["2027-01-04"]);
});
test("birthday rules handle year rollover and leap days", () => {
  assert.equal(lifecycleCandidates([owner], [{ ...pet, date_of_birth: "2020-01-04", rabies_expiration_date: null }], "2026-12-04")[0].eventDate, "2027-01-04");
  assert.equal(birthdayOccursOn("2000-02-29", "2027-02-28"), true);
  assert.equal(birthdayOccursOn("2000-02-29", "2028-02-28"), false);
  assert.equal(birthdayOccursOn("2000-02-29", "2028-02-29"), true);
  assert.equal(birthdayOccursOn(null, "2027-02-28"), false);
});
test("short months use the last available day without duplicate reminders", () => {
  const dates = (dob: string, today: string) =>
    lifecycleCandidates([owner], [{ ...pet, date_of_birth: dob }], today).map(r => r.eventDate);
  assert.deepEqual(dates("2020-03-31", "2027-02-28"), ["2027-03-31"]);
  assert.deepEqual(dates("2020-03-31", "2028-02-28"), []);
  assert.deepEqual(dates("2020-03-31", "2028-02-29"), ["2028-03-31"]);
  assert.deepEqual(dates("2020-02-29", "2027-01-28"), ["2027-02-28"]);
  assert.deepEqual(dates("2020-02-29", "2027-01-29"), []);
  assert.deepEqual(dates("2020-02-29", "2028-01-29"), ["2028-02-29"]);
  assert.deepEqual(dates("2020-02-28", "2027-01-31"), []);
});
test("owner gets one birthday greeting for multiple pets, with missing names handled", () => {
  const due = lifecycleCandidates([owner], [pet, { ...pet, id: "pet2", name: "Otto" }], "2026-12-02");
  const birthdays = due.filter((r) => r.type === "owner_birthday");
  assert.equal(birthdays.length, 1);
  assert.match(buildLifecycleCopy(birthdays[0]).email.text, /Bella, Otto/);
  assert.doesNotMatch(buildLifecycleCopy(lifecycleCandidates([owner], [], "2026-12-02")[0]).email.text, /undefined|null/);
});
test("English templates include gift pack and preserve safely escaped pet names", () => {
  const reminder = lifecycleCandidates([owner], [{ ...pet, name: "<Bella>" }], "2026-11-16")[0];
  const copy = buildLifecycleCopy(reminder);
  assert.match(copy.sms, /in one month/);
  assert.match(copy.email.text, /one month away/);
  assert.match(copy.sms, /birthday gift pack/);
  assert.match(copy.email.text, /December 16, 2026/);
  assert.match(copy.email.html, /&lt;Bella&gt;/);
  assert.doesNotMatch(copy.email.html, /<Bella>/);
});
test("stable dedupe keys separate years, pets, and delivery channels", () => {
  const reminder = lifecycleCandidates([owner], [pet], "2026-11-16")[0];
  assert.equal(reminderKey(reminder, "sms"), reminderKey(reminder, "sms"));
  assert.notEqual(reminderKey(reminder, "sms"), reminderKey(reminder, "email"));
  assert.notEqual(reminderKey(reminder, "sms"), reminderKey({ ...reminder, eventDate: "2027-12-16" }, "sms"));
});
test("overdue notes stop after the expiration is updated and omit exemptions", () => {
  assert.equal(vaccineDueNote([pet], "2026-12-16"), "");
  assert.match(vaccineDueNote([pet], "2026-12-17"), /VACCINE DUE — Bella: Rabies/);
  assert.equal(vaccineDueNote([{ ...pet, rabies_expiration_date: "2027-12-16" }], "2026-12-17"), "");
  assert.equal(vaccineDueNote([{ ...pet, rabies_status: "medical_exemption" }], "2026-12-17"), "");
});
test("latest non-rejected upload supplies legacy expiration and supersedes old records", () => {
  const legacy = { ...pet, rabies_expiration_date: null, pet_vaccination_records: [
    { expiration_date: "2025-12-01", verification_status: "verified", created_at: "2024-01-01" },
    { expiration_date: "2027-12-01", verification_status: "pending", created_at: "2026-01-01" },
  ] };
  assert.equal(vaccineDueNote([legacy], "2026-12-02"), "");
});
