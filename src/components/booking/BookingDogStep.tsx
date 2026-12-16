"use client";

import Link from "next/link";
import { GroomingScheduleFields } from "@/components/account/GroomingScheduleFields";
import {
  isGroomingSchedule,
  type GroomingSchedule,
} from "@/lib/pets/grooming-schedule";
import { useEffect, useState } from "react";
import { PetProfileFieldsForm } from "@/components/account/PetProfileFieldsForm";
import {
  bookingCardClass,
  bookingNoticeClass,
  bookingPrimaryBtnClass,
} from "@/components/booking/booking-ui";
import { formatPetAgeLabel, getPetAgeYears } from "@/lib/pet-age";
import { petReadyToBook, type PetProfile } from "@/lib/pets";
import { mapPetProfileToWriteInput } from "@/lib/pets/map";
import {
  PetValidationError,
  validateCreatePetInput,
} from "@/lib/pets/validation";
import { createClient } from "@/lib/supabase/client";
import { fetchCustomerPets, updateCustomerPet } from "@/lib/pets/client";

type Props = {
  draftPet: PetProfile;
  onResetDraft: () => void;
  onDraftChange: (updates: Partial<PetProfile>) => void;
  picked: PetProfile[];
  onPick: (pets: PetProfile[]) => void;
  onContinue: (pets: PetProfile[]) => void | Promise<void>;
  excludedPetIds?: string[];
  onBack?: () => void;
};

export function BookingDogStep({
  picked,
  onPick,
  draftPet,
  onResetDraft,
  onDraftChange,
  onContinue,
  excludedPetIds = [],
  onBack,
}: Props) {
  const [adding, setAdding] = useState(
    Boolean(draftPet.name) && draftPet.id.startsWith("draft-"),
  );
  const [missingPreferencesPet, setMissingPreferencesPet] =
    useState<PetProfile | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [existingPets, setExistingPets] = useState<PetProfile[]>([]);
  const [loadingPets, setLoadingPets] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (cancelled) return;
        setLoggedIn(Boolean(user));
        if (!user) {
          setLoadingPets(false);
          return;
        }
        try {
          const pets = await fetchCustomerPets();
          if (!cancelled) setExistingPets(pets);
        } catch {
          if (!cancelled) setExistingPets([]);
        }
      } catch {
        if (!cancelled) setLoggedIn(false);
      } finally {
        if (!cancelled) setLoadingPets(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  function validateDraft(): string | null {
    try {
      validateCreatePetInput(mapPetProfileToWriteInput(draftPet));
    } catch (err) {
      if (err instanceof PetValidationError) return err.message;
      return "Please complete this dog's details.";
    }
    return isGroomingSchedule(draftPet.groomingSchedule)
      ? null
      : "Complete the grooming preferences.";
  }

  async function handleContinue(includeNew: boolean) {
    const message = includeNew ? validateDraft() : null;
    if (message) {
      setError(message);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onContinue(includeNew ? [...picked, draftPet] : picked);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save this dog's details.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function saveMissingPreferences(
    groomingSchedule = missingPreferencesPet?.groomingSchedule,
    advance = true,
  ) {
    if (!missingPreferencesPet || !isGroomingSchedule(groomingSchedule)) {
      setError("Complete the grooming preferences.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const updated = await updateCustomerPet(missingPreferencesPet.id, {
        groomingSchedule,
      });
      setExistingPets((current) =>
        current.map((pet) => (pet.id === updated.id ? updated : pet)),
      );
      if (advance) {
        onPick([...picked, updated]);
        setMissingPreferencesPet(null);
      } else {
        setMissingPreferencesPet(updated);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save grooming preferences.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (missingPreferencesPet) {
    return (
      <section className={`${bookingNoticeClass} space-y-5`}>
        <h2 className="font-display text-3xl text-ink">
          {missingPreferencesPet.name}
        </h2>
        <GroomingScheduleFields
          value={missingPreferencesPet.groomingSchedule}
          onChange={(groomingSchedule) =>
            setMissingPreferencesPet({
              ...missingPreferencesPet,
              groomingSchedule,
            })
          }
          onSaveCustom={(groomingSchedule: Partial<GroomingSchedule>) => {
            setMissingPreferencesPet({
              ...missingPreferencesPet,
              groomingSchedule,
            });
            void saveMissingPreferences(groomingSchedule, false);
          }}
          disabled={submitting}
          required
        />
        {error ? (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void saveMissingPreferences()}
            className={bookingPrimaryBtnClass}
          >
            {submitting ? "Saving…" : "Continue"}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setMissingPreferencesPet(null);
              setError(null);
            }}
            className="underline"
          >
            Back to your dogs
          </button>
        </div>
      </section>
    );
  }

  const choices = [
    ...existingPets,
    ...picked.filter(
      (p) => !existingPets.some((existing) => existing.id === p.id),
    ),
  ].filter(
    (pet) =>
      !excludedPetIds.includes(pet.id) &&
      (petReadyToBook(pet) || picked.some((p) => p.id === pet.id)),
  );
  const showForm = adding || choices.length === 0;
  const count = picked.length + Number(showForm);

  function toggle(pet: PetProfile) {
    setError(null);
    if (picked.some((p) => p.id === pet.id)) {
      onPick(picked.filter((p) => p.id !== pet.id));
    } else if (!isGroomingSchedule(pet.groomingSchedule)) {
      setMissingPreferencesPet(pet);
    } else {
      onPick([...picked, pet]);
    }
  }

  return (
    <section>
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="font-body mb-6 text-sm text-ink underline"
        >
          ← Back to your dogs
        </button>
      ) : null}
      <p className="font-body text-[12px] font-medium uppercase tracking-[0.18em] text-taupe">
        About Your Pup
      </p>
      <h2 className="font-display mt-4 text-3xl text-ink md:text-4xl">
        Which dogs would you like to book?
      </h2>
      <p className="font-body mt-4 text-sm text-taupe">
        Choose every dog joining this visit. You’ll pick services for each dog
        in the order you select them, then choose one appointment time.
      </p>

      {loadingPets && !picked.length ? (
        <p className="mt-8 text-taupe">Loading your dogs…</p>
      ) : (
        <>
          {choices.length > 0 && (
            <fieldset className="mt-8 space-y-3">
              <legend className="mb-3 font-medium text-ink">
                Dogs for this visit
              </legend>
              {choices.map((pet) => {
                const age = getPetAgeYears(pet);
                const position = picked.findIndex((p) => p.id === pet.id);
                const checked = position >= 0;
                return (
                  <label
                    key={pet.id}
                    className={
                      bookingCardClass +
                      " flex cursor-pointer items-center gap-4 rounded-2xl " +
                      (checked
                        ? "border-deep-lavender ring-1 ring-deep-lavender"
                        : "")
                    }
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(pet)}
                      className="h-5 w-5 shrink-0 accent-deep-lavender"
                    />
                    <span className="min-w-0 break-words">
                      <span className="block font-display text-2xl text-ink">
                        {pet.name}
                      </span>
                      <span className="text-sm text-taupe">
                        {pet.breed} · {pet.weightLbs} lbs
                        {age != null && " · " + formatPetAgeLabel(age)}
                      </span>
                    </span>
                    {checked && picked.length > 1 && (
                      <span className="ml-auto shrink-0 text-sm font-medium text-deep-lavender">
                        Dog {position + 1}
                      </span>
                    )}
                  </label>
                );
              })}
              <button
                type="button"
                aria-expanded={adding}
                onClick={() => {
                  if (adding) onResetDraft();
                  setAdding(!adding);
                  setError(null);
                }}
                className="py-3 font-medium text-deep-lavender underline underline-offset-4"
              >
                {adding ? "Cancel new dog" : "+ Add a New Dog"}
              </button>
            </fieldset>
          )}
          {showForm && (
            <div className={bookingNoticeClass + " mt-8 space-y-5"}>
              <p className="font-medium text-ink">Dog details</p>
              <PetProfileFieldsForm
                pet={draftPet}
                onPetChange={onDraftChange}
                variant="booking"
                groomingScheduleRequired
              />
            </div>
          )}
          {error ? (
            <p className="font-body text-sm text-red-700" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="button"
            disabled={loadingPets || submitting || !count}
            onClick={() => void handleContinue(showForm)}
            className={bookingPrimaryBtnClass + " mt-6"}
          >
            {submitting
              ? "Continuing…"
              : count > 1
                ? "Continue with " + count + " Dogs"
                : count && !showForm
                  ? "Continue with " + picked[0].name
                  : "Continue"}
          </button>
        </>
      )}

      {!loadingPets && !loggedIn ? (
        <p className="font-body mt-6 text-[13px] leading-relaxed text-taupe">
          Already have an account?{" "}
          <Link href="/login?next=/book" className="text-ink underline">
            Sign in
          </Link>{" "}
          to use a dog already on file.
        </p>
      ) : null}
    </section>
  );
}
