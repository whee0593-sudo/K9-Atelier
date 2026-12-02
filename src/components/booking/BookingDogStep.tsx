"use client";

import Link from "next/link";
import { GroomingScheduleFields } from "@/components/account/GroomingScheduleFields";
import { isGroomingSchedule, type GroomingSchedule } from "@/lib/pets/grooming-schedule";
import { useEffect, useState } from "react";
import { PetProfileFieldsForm } from "@/components/account/PetProfileFieldsForm";
import {
  bookingCardClass,
  bookingNoticeClass,
  bookingPrimaryBtnClass,
} from "@/components/booking/booking-ui";
import { formatPetAgeLabel, getPetAgeYears } from "@/lib/pet-age";
import {
  petReadyToBook,
  type PetProfile,
} from "@/lib/pets";
import { mapPetProfileToWriteInput } from "@/lib/pets/map";
import { PetValidationError, validateCreatePetInput } from "@/lib/pets/validation";
import { createClient } from "@/lib/supabase/client";
import { fetchCustomerPets, updateCustomerPet } from "@/lib/pets/client";

type Props = {
  draftPet: PetProfile;
  onDraftChange: (updates: Partial<PetProfile>) => void;
  onContinue: (pet: PetProfile) => void | Promise<void>;
  excludedPetIds?: string[];
  onBack?: () => void;
};

export function BookingDogStep({ draftPet, onDraftChange, onContinue, excludedPetIds = [], onBack }: Props) {
  const [missingPreferencesPet, setMissingPreferencesPet] = useState<PetProfile | null>(null);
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
        const { data: { user } } = await supabase.auth.getUser();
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
      validateCreatePetInput(mapPetProfileToWriteInput(draftPet, { includeAllergies: false }));
    } catch (err) {
      if (err instanceof PetValidationError) return err.message;
      return "Please complete this dog's details.";
    }
    return isGroomingSchedule(draftPet.groomingSchedule) ? null : "Complete the grooming preferences.";
  }

  async function handleContinue() {
    const message = validateDraft();
    if (message) {
      setError(message);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onContinue(draftPet);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save this dog's details.",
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
      setExistingPets((current) => current.map((pet) => pet.id === updated.id ? updated : pet));
      if (advance) {
        await onContinue(updated);
        setMissingPreferencesPet(null);
      } else {
        setMissingPreferencesPet(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save grooming preferences.");
    } finally {
      setSubmitting(false);
    }
  }

  if (missingPreferencesPet) {
    return (
      <section className={`${bookingNoticeClass} space-y-5`}>
        <h2 className="font-display text-3xl text-ink">{missingPreferencesPet.name}</h2>
        <GroomingScheduleFields
          value={missingPreferencesPet.groomingSchedule}
          onChange={(groomingSchedule) => setMissingPreferencesPet({ ...missingPreferencesPet, groomingSchedule })}
          onSaveCustom={(groomingSchedule: Partial<GroomingSchedule>) => {
            setMissingPreferencesPet({ ...missingPreferencesPet, groomingSchedule });
            void saveMissingPreferences(groomingSchedule, false);
          }}
          disabled={submitting}
          required
        />
        {error ? <p role="alert" className="text-red-700">{error}</p> : null}
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" disabled={submitting} onClick={() => void saveMissingPreferences()} className={bookingPrimaryBtnClass}>
            {submitting ? "Saving…" : "Continue"}
          </button>
          <button type="button" disabled={submitting} onClick={() => { setMissingPreferencesPet(null); setError(null); }} className="underline">
            Back to your dogs
          </button>
        </div>
      </section>
    );
  }

  const readyExisting = existingPets.filter((pet) => petReadyToBook(pet) && !excludedPetIds.includes(pet.id));

  return (
    <section>
      {onBack ? <button type="button" onClick={onBack} className="font-body mb-6 text-sm text-ink underline">← Back to your dogs</button> : null}
      <p className="font-body text-[12px] font-medium uppercase tracking-[0.18em] text-taupe">
        About Your Pup
      </p>
      <h2 className="font-display mt-4 text-3xl text-ink md:text-4xl">
        Who Are We Welcoming?
      </h2>
      <p className="font-body mt-4 text-sm text-taupe">
        Tell us about the dog we will groom. This becomes part of their private
        profile.
      </p>

      {loggedIn && loadingPets ? (
        <p className="font-body mt-8 text-sm text-taupe">Loading your dogs…</p>
      ) : null}

      {readyExisting.length > 0 ? (
        <div className="mt-8 space-y-4">
          <p className="font-body text-[12px] font-medium uppercase tracking-[0.16em] text-deep-lavender">
            Dogs already in your profile
          </p>
          <ul className="space-y-3">
            {readyExisting.map((pet) => (
              <li key={pet.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (isGroomingSchedule(pet.groomingSchedule)) void onContinue(pet);
                    else {
                      setError(null);
                      setMissingPreferencesPet(pet);
                    }
                  }}
                  className={`${bookingCardClass} w-full hover:border-champagne/60`}
                >
                  <p className="font-body text-[12px] font-medium uppercase tracking-[0.18em] text-taupe">
                    {pet.name}
                  </p>
                  <p className="font-display mt-2 text-2xl text-ink">{pet.breed}</p>
                  <p className="font-body mt-2 text-sm text-taupe">
                    {(() => {
                      const age = getPetAgeYears(pet);
                      return age != null
                        ? `${pet.weightLbs} lbs · ${formatPetAgeLabel(age)}`
                        : `${pet.weightLbs} lbs`;
                    })()}
                  </p>
                  <span className={`${bookingPrimaryBtnClass} mt-6`}>
                    Continue with {pet.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className={`${bookingNoticeClass} mt-8 space-y-5`}>
        <p className="font-body text-[12px] font-medium uppercase tracking-[0.16em] text-deep-lavender">
          {readyExisting.length > 0 ? "Or add another dog" : "Dog details"}
        </p>
        <PetProfileFieldsForm
          pet={draftPet}
          onPetChange={onDraftChange}
          variant="booking"
          groomingScheduleRequired
        />
        {error ? (
          <p className="font-body text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleContinue()}
          className={bookingPrimaryBtnClass}
        >
          {submitting ? "Continuing…" : "Continue"}
        </button>
      </div>

      {!loggedIn ? (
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
