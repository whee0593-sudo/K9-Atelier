"use client";

import React from "react";
import { GroomingScheduleFields } from "./GroomingScheduleFields";
import { isGroomingSchedule } from "@/lib/pets/grooming-schedule";
import { AllergyFields } from "@/components/account/AllergyFields";
import { PetBirthdayFields } from "@/components/account/PetBirthdayFields";
import {
  bookingFieldClass,
  bookingLabelClass,
} from "@/components/booking/booking-ui";
import { PetScalarFields } from "@/components/account/PetScalarFields";
import { filterFieldsByAudience, getAccountSection } from "@/lib/account-fields";
import type { PetProfile } from "@/lib/pets";

const petSectionFields = filterFieldsByAudience(
  getAccountSection("pets")?.fields ?? [],
  "customer",
).filter((field) => field.id !== "ageYears");

const weightIndex = petSectionFields.findIndex((field) => field.id === "weightLbs");
const fieldsBeforeBirthday =
  weightIndex >= 0 ? petSectionFields.slice(0, weightIndex + 1) : [];
const fieldsAfterBirthday =
  weightIndex >= 0 ? petSectionFields.slice(weightIndex + 1) : petSectionFields;

type Props = {
  pet: PetProfile;
  onPetChange: (updates: Partial<PetProfile>) => void;
  variant?: "account" | "booking";
  petPersisted?: boolean;
  vaccinationUploading?: boolean;
  vaccinationAudience?: "customer" | "admin";
  onVaccinationUpload?: (file: File) => Promise<void>;
  showRequired?: boolean;
  groomingScheduleRequired?: boolean;
  groomingScheduleDisabled?: boolean;
  onSaveCustomGroomingFrequency?: (value: NonNullable<PetProfile["groomingSchedule"]>) => void;
};

export function PetProfileFieldsForm({
  pet,
  onPetChange,
  variant = "account",
  petPersisted,
  vaccinationUploading,
  vaccinationAudience = "customer",
  onVaccinationUpload,
  showRequired = true,
  groomingScheduleRequired = false,
  groomingScheduleDisabled,
  onSaveCustomGroomingFrequency,
}: Props) {
  return (
    <div className="space-y-5">
      <PetScalarFields
        fields={fieldsBeforeBirthday}
        pet={pet}
        onPetChange={onPetChange}
        variant={variant}
        showRequired={showRequired}
      />
      <PetBirthdayFields
        pet={pet}
        onChange={onPetChange}
        inputClassName={
          variant === "booking" ? bookingFieldClass : undefined
        }
        labelClassName={
          variant === "booking" ? bookingLabelClass : undefined
        }
      />
      <PetScalarFields
        fields={
          vaccinationAudience === "admin"
            ? fieldsAfterBirthday
            : fieldsAfterBirthday.filter((field) => field.type !== "file")
        }
        pet={pet}
        onPetChange={onPetChange}
        variant={variant}
        petPersisted={petPersisted}
        vaccinationUploading={vaccinationUploading}
        vaccinationAudience={vaccinationAudience}
        onVaccinationUpload={onVaccinationUpload}
        showRequired={showRequired}
      />
      {!groomingScheduleRequired && !isGroomingSchedule(pet.groomingSchedule) ? (
        <p>Grooming preferences incomplete</p>
      ) : null}
      <GroomingScheduleFields
        value={pet.groomingSchedule}
        required={groomingScheduleRequired}
        disabled={groomingScheduleDisabled}
        onSaveCustom={onSaveCustomGroomingFrequency}
        onChange={(groomingSchedule) => onPetChange({ groomingSchedule })}
      />
      <AllergyFields
        name={`pet-allergy-${pet.id}`}
        status={pet.allergyStatus}
        details={pet.allergyDetails}
        onStatusChange={(allergyStatus) =>
          onPetChange({
            allergyStatus,
            allergyDetails: allergyStatus === "yes" ? pet.allergyDetails : "",
          })
        }
        onDetailsChange={(allergyDetails) => onPetChange({ allergyDetails })}
        inputClassName={variant === "booking" ? bookingFieldClass : undefined}
        labelClassName={variant === "booking" ? bookingLabelClass : undefined}
      />
    </div>
  );
}
