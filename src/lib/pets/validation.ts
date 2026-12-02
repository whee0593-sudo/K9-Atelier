import { isGroomingSchedule } from "./grooming-schedule";
import { readAllergyStatus } from "@/lib/allergies";
import { parseDateOfBirth } from "@/lib/pet-age";
import {
  PET_SEX_OPTIONS,
  parsePetRabiesStatus,
  type PetRabiesStatus,
  type PetWriteInput,
} from "@/lib/pets/types";

export class PetValidationError extends Error {
  readonly field?: string;

  constructor(message: string, field?: string) {
    super(message);
    this.name = "PetValidationError";
    this.field = field;
  }
}

const CREATE_FIELDS = [
  "name",
  "breed",
  "weightLbs",
  "dateOfBirth",
  "approximateAgeYears",
  "sex",
  "temperamentNotes",
  "healthComfortNotes",
  "groomingPreferences",
  "groomingSchedule",
  "allergyStatus",
  "allergyDetails",
  "rabiesStatus",
  "rabiesExpirationDate",
] as const;

const UPDATE_FIELDS = [...CREATE_FIELDS] as const;

const MAX_NAME_LENGTH = 80;
const MAX_BREED_LENGTH = 80;
const MAX_NOTES_LENGTH = 2000;
const MAX_WEIGHT_LBS = 200 as const;
const MIN_WEIGHT_LBS = 0.1;
const MAX_APPROX_AGE_YEARS = 30;
const MIN_APPROX_AGE_YEARS = 0.1;

function assertPlainObject(value: unknown): Record<string, unknown> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    throw new PetValidationError("Invalid request body.");
  }
  return value as Record<string, unknown>;
}

export function assertKnownPetInputKeys(
  body: unknown,
  mode: "create" | "update",
): void {
  const record = assertPlainObject(body);
  const allowed = new Set<string>(
    mode === "create" ? CREATE_FIELDS : UPDATE_FIELDS,
  );

  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new PetValidationError(`Unknown field: ${key}`, key);
    }
  }
}

function normalizeOptionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") {
    throw new PetValidationError(`${field} must be text.`, field);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new PetValidationError(
      `${field} must be ${maxLength} characters or fewer.`,
      field,
    );
  }
  return trimmed;
}

function normalizeRequiredText(
  value: unknown,
  field: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new PetValidationError(`${field} is required.`, field);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new PetValidationError(`${field} is required.`, field);
  }
  if (trimmed.length > maxLength) {
    throw new PetValidationError(
      `${field} must be ${maxLength} characters or fewer.`,
      field,
    );
  }
  return trimmed;
}

function normalizeWeightLbs(value: unknown): number {
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new PetValidationError("Weight must be a number.", "weightLbs");
    }
    value = parsed;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new PetValidationError("Weight is required.", "weightLbs");
  }
  if (value <= 0 || value > MAX_WEIGHT_LBS) {
    throw new PetValidationError(
      `Weight must be greater than 0 and at most ${MAX_WEIGHT_LBS} lbs.`,
      "weightLbs",
    );
  }
  return Math.round(value * 10) / 10;
}

function normalizeDateOfBirth(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") {
    throw new PetValidationError("Date of birth must be a date string.", "dateOfBirth");
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = parseDateOfBirth(trimmed);
  if (!date) {
    throw new PetValidationError("Date of birth is invalid.", "dateOfBirth");
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (date.getTime() > today.getTime()) {
    throw new PetValidationError("Date of birth cannot be in the future.", "dateOfBirth");
  }
  return trimmed;
}

function normalizeApproximateAgeYears(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new PetValidationError(
        "Approximate age must be a number.",
        "approximateAgeYears",
      );
    }
    value = parsed;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new PetValidationError(
      "Approximate age must be a number.",
      "approximateAgeYears",
    );
  }
  if (value < MIN_APPROX_AGE_YEARS || value > MAX_APPROX_AGE_YEARS) {
    throw new PetValidationError(
      `Approximate age must be between ${MIN_APPROX_AGE_YEARS} and ${MAX_APPROX_AGE_YEARS} years.`,
      "approximateAgeYears",
    );
  }
  return Math.round(value * 10) / 10;
}

function normalizeSex(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") {
    throw new PetValidationError("Sex must be a supported value.", "sex");
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!PET_SEX_OPTIONS.includes(trimmed as (typeof PET_SEX_OPTIONS)[number])) {
    throw new PetValidationError("Sex must be a supported value.", "sex");
  }
  return trimmed;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function normalizeRabiesExpirationDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") {
    throw new PetValidationError(
      "Enter a valid expiration date (YYYY-MM-DD).",
      "rabiesExpirationDate",
    );
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = ISO_DATE.exec(trimmed);
  if (!match) {
    throw new PetValidationError(
      "Enter a valid expiration date (YYYY-MM-DD).",
      "rabiesExpirationDate",
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new PetValidationError(
      "Enter a valid expiration date (YYYY-MM-DD).",
      "rabiesExpirationDate",
    );
  }
  return trimmed;
}

function normalizeRabiesStatus(value: unknown): PetRabiesStatus | null {
  if (value == null || value === "") return null;
  const parsed = parsePetRabiesStatus(value);
  if (!parsed) {
    throw new PetValidationError(
      "Choose current rabies vaccination or a veterinarian-issued medical exemption.",
      "rabiesStatus",
    );
  }
  return parsed;
}

function assertBirthStrategy(
  dateOfBirth: string | null,
  approximateAgeYears: number | null,
): void {
  if (dateOfBirth && approximateAgeYears != null) {
    throw new PetValidationError(
      "Provide either date of birth or approximate age, not both.",
    );
  }
}

function validateWriteFields(
  body: Record<string, unknown>,
  mode: "create" | "update",
): PetWriteInput | Partial<PetWriteInput> {
  assertKnownPetInputKeys(body, mode);
  const groomingSchedule = body.groomingSchedule;
  if (groomingSchedule !== undefined && !isGroomingSchedule(groomingSchedule)) {
    throw new PetValidationError("Complete the grooming preferences.", "groomingSchedule");
  }

  const required = mode === "create";
  const name =
    body.name !== undefined || required
      ? normalizeRequiredText(body.name, "name", MAX_NAME_LENGTH)
      : undefined;
  const breed =
    body.breed !== undefined || required
      ? normalizeRequiredText(body.breed, "breed", MAX_BREED_LENGTH)
      : undefined;
  const weightLbs =
    body.weightLbs !== undefined || required
      ? normalizeWeightLbs(body.weightLbs)
      : undefined;

  const dateOfBirth =
    body.dateOfBirth !== undefined
      ? normalizeDateOfBirth(body.dateOfBirth)
      : undefined;
  const approximateAgeYears =
    body.approximateAgeYears !== undefined
      ? normalizeApproximateAgeYears(body.approximateAgeYears)
      : undefined;

  const sex = body.sex !== undefined ? normalizeSex(body.sex) : undefined;
  const temperamentNotes =
    body.temperamentNotes !== undefined
      ? normalizeOptionalText(body.temperamentNotes, "temperamentNotes", MAX_NOTES_LENGTH)
      : undefined;
  const healthComfortNotes =
    body.healthComfortNotes !== undefined
      ? normalizeOptionalText(body.healthComfortNotes, "healthComfortNotes", MAX_NOTES_LENGTH)
      : undefined;
  const groomingPreferences =
    body.groomingPreferences !== undefined
      ? normalizeOptionalText(body.groomingPreferences, "groomingPreferences", MAX_NOTES_LENGTH)
      : undefined;
  const allergyStatus =
    body.allergyStatus !== undefined
      ? readAllergyStatus(body.allergyStatus)
      : undefined;
  if (body.allergyStatus !== undefined && allergyStatus === undefined) {
    throw new PetValidationError(
      "Choose Yes, No known allergies, or Not sure.",
      "allergyStatus",
    );
  }
  const allergyDetails =
    body.allergyDetails !== undefined
      ? normalizeOptionalText(body.allergyDetails, "allergyDetails", MAX_NOTES_LENGTH)
      : undefined;
  if (
    allergyStatus &&
    allergyStatus !== "yes" &&
    allergyDetails
  ) {
    throw new PetValidationError(
      "Allergy details are saved only when you choose Yes.",
      "allergyDetails",
    );
  }
  const rabiesStatus =
    body.rabiesStatus !== undefined ? normalizeRabiesStatus(body.rabiesStatus) : undefined;
  const rabiesExpirationDate =
    body.rabiesExpirationDate !== undefined
      ? normalizeRabiesExpirationDate(body.rabiesExpirationDate)
      : undefined;

  const resolvedDate =
    dateOfBirth !== undefined ? dateOfBirth : mode === "create" ? null : undefined;
  const resolvedApprox =
    approximateAgeYears !== undefined
      ? approximateAgeYears
      : mode === "create"
        ? null
        : undefined;

  if (resolvedDate !== undefined && resolvedApprox !== undefined) {
    assertBirthStrategy(resolvedDate ?? null, resolvedApprox ?? null);
  }

  if (mode === "create") {
    assertBirthStrategy(resolvedDate ?? null, resolvedApprox ?? null);
    return {
      name: name!,
      breed: breed!,
      weightLbs: weightLbs!,
      dateOfBirth: resolvedDate ?? null,
      approximateAgeYears: resolvedApprox ?? null,
      sex: sex ?? null,
      temperamentNotes: temperamentNotes ?? null,
      healthComfortNotes: healthComfortNotes ?? null,
      groomingPreferences: groomingPreferences ?? null,
      ...(groomingSchedule ? { groomingSchedule } : {}),
      allergyStatus: allergyStatus ?? null,
      allergyDetails: allergyStatus === "yes" ? allergyDetails ?? null : null,
      rabiesStatus: rabiesStatus ?? null,
      rabiesExpirationDate: rabiesExpirationDate ?? null,
    };
  }

  if (
    name === undefined &&
    breed === undefined &&
    weightLbs === undefined &&
    dateOfBirth === undefined &&
    approximateAgeYears === undefined &&
    sex === undefined &&
    temperamentNotes === undefined &&
    healthComfortNotes === undefined &&
    groomingPreferences === undefined &&
    groomingSchedule === undefined &&
    allergyStatus === undefined &&
    allergyDetails === undefined &&
    rabiesStatus === undefined &&
    rabiesExpirationDate === undefined
  ) {
    throw new PetValidationError("No valid fields provided to update.");
  }

  const partial: Partial<PetWriteInput> = {};
  if (groomingSchedule) partial.groomingSchedule = groomingSchedule;
  if (name !== undefined) partial.name = name;
  if (breed !== undefined) partial.breed = breed;
  if (weightLbs !== undefined) partial.weightLbs = weightLbs;
  if (dateOfBirth !== undefined) partial.dateOfBirth = dateOfBirth;
  if (approximateAgeYears !== undefined) {
    partial.approximateAgeYears = approximateAgeYears;
  }
  if (sex !== undefined) partial.sex = sex;
  if (temperamentNotes !== undefined) partial.temperamentNotes = temperamentNotes;
  if (healthComfortNotes !== undefined) {
    partial.healthComfortNotes = healthComfortNotes;
  }
  if (groomingPreferences !== undefined) {
    partial.groomingPreferences = groomingPreferences;
  }
  if (allergyStatus !== undefined) {
    partial.allergyStatus = allergyStatus;
    partial.allergyDetails =
      allergyStatus === "yes" ? allergyDetails ?? null : null;
  } else if (allergyDetails !== undefined && allergyDetails !== null) {
    throw new PetValidationError(
      "Choose Yes before describing allergies.",
      "allergyStatus",
    );
  }
  if (rabiesStatus !== undefined) partial.rabiesStatus = rabiesStatus;
  if (rabiesExpirationDate !== undefined) {
    partial.rabiesExpirationDate = rabiesExpirationDate;
  }

  return partial as PetWriteInput;
}

export function validateCreatePetInput(body: unknown): PetWriteInput {
  return validateWriteFields(assertPlainObject(body), "create") as PetWriteInput;
}

export type OptionalStaffPetInput = {
  name: string;
  breed: string;
  weightLbs: number | null;
  dateOfBirth: string | null;
  approximateAgeYears: number | null;
  sex: string | null;
  temperamentNotes: string | null;
  healthComfortNotes: string | null;
  groomingPreferences: string | null;
  groomingSchedule?: import("./grooming-schedule").GroomingSchedule;
  rabiesStatus: PetRabiesStatus | null;
  rabiesExpirationDate: string | null;
  adminServiceNotes: string;
};

function optionalWeightLbs(value: unknown): number | null {
  if (value == null || value === "" || value === 0) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  return normalizeWeightLbs(value);
}

/** Staff may file a dog with any subset of the pet profile, including none of the usual columns. */
export function validateOptionalStaffPetInput(body: unknown): OptionalStaffPetInput | null {
  if (body == null) return null;
  const record = assertPlainObject(body);
  const name = normalizeOptionalText(record.name, "name", MAX_NAME_LENGTH) ?? "";
  const breed = normalizeOptionalText(record.breed, "breed", MAX_BREED_LENGTH) ?? "";
  const weightLbs =
    record.weightLbs === undefined ? null : optionalWeightLbs(record.weightLbs);
  const dateOfBirth =
    record.dateOfBirth === undefined ? null : normalizeDateOfBirth(record.dateOfBirth);
  const approximateAgeYears =
    record.approximateAgeYears === undefined
      ? null
      : normalizeApproximateAgeYears(record.approximateAgeYears);
  assertBirthStrategy(dateOfBirth, approximateAgeYears);
  const sex = record.sex === undefined ? null : normalizeSex(record.sex);
  const temperamentNotes =
    record.temperamentNotes === undefined
      ? null
      : normalizeOptionalText(record.temperamentNotes, "temperamentNotes", MAX_NOTES_LENGTH);
  const healthComfortNotes =
    record.healthComfortNotes === undefined
      ? null
      : normalizeOptionalText(
          record.healthComfortNotes,
          "healthComfortNotes",
          MAX_NOTES_LENGTH,
        );
  const groomingPreferences =
    record.groomingPreferences === undefined
      ? null
      : normalizeOptionalText(
          record.groomingPreferences,
          "groomingPreferences",
          MAX_NOTES_LENGTH,
        );
  const rabiesStatus =
    record.rabiesStatus === undefined ? null : normalizeRabiesStatus(record.rabiesStatus);
  const rabiesExpirationDate =
    record.rabiesExpirationDate === undefined
      ? null
      : normalizeRabiesExpirationDate(record.rabiesExpirationDate);
  const adminServiceNotes =
    normalizeOptionalText(record.adminServiceNotes, "adminServiceNotes", MAX_NOTES_LENGTH) ??
    "";

  const hasContent = Boolean(
    name ||
      breed ||
      weightLbs != null ||
      dateOfBirth ||
      approximateAgeYears != null ||
      sex ||
      temperamentNotes ||
      healthComfortNotes ||
      groomingPreferences ||
      rabiesStatus ||
      rabiesExpirationDate ||
      adminServiceNotes,
  );
  if (!hasContent) return null;
  const groomingSchedule = record.groomingSchedule;
  if (!isGroomingSchedule(groomingSchedule)) {
    throw new PetValidationError("Complete the grooming preferences.", "groomingSchedule");
  }

  return {
    name,
    breed,
    weightLbs,
    dateOfBirth,
    approximateAgeYears,
    sex,
    temperamentNotes,
    healthComfortNotes,
    groomingPreferences,
    groomingSchedule,
    rabiesStatus,
    rabiesExpirationDate,
    adminServiceNotes,
  };
}

export function validateUpdatePetInput(body: unknown): Partial<PetWriteInput> {
  return validateWriteFields(assertPlainObject(body), "update");
}

export function validatePetId(petId: string | undefined): string {
  if (!petId || !/^[0-9a-f-]{36}$/i.test(petId)) {
    throw new PetValidationError("Pet not found.");
  }
  return petId;
}
