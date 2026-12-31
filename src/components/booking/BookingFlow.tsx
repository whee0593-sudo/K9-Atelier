"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { PetProfile } from "@/lib/pets";
import { fetchCustomerAppointments } from "@/lib/appointments/client";
import { appointmentIsUpcoming, appointmentStatusLabel } from "@/lib/appointments/map";
import type { AppointmentRecord } from "@/lib/appointments/types";
import {
  getAddOnService,
  findCatalogService,
  isCustomCreativeDesignSelection,
  isServiceAvailableForPet,
  type BookableService,
} from "@/lib/services";
import { guestBookingSelectionError } from "@/lib/booking-price";
import { getServiceDisplayName } from "@/lib/service-display";
import type { ServiceAddress, TravelQuote } from "@/lib/travel";
import { ARRIVAL_WINDOW_PENDING_LABEL } from "@/lib/appointments/arrival-window";
import type { TimePreference } from "@/lib/booking-schedule";
import { BookingProgress } from "@/components/booking/BookingProgress";
import {
  BookingPoliciesModal,
  type BookingPolicySectionId,
} from "@/components/booking/BookingPoliciesModal";
import { BookingDogStep } from "@/components/booking/BookingDogStep";
import { BookingLocationTimeStep } from "@/components/booking/BookingLocationTimeStep";
import {
  BookingExperienceStep,
  isCreativeServiceSelection,
} from "@/components/booking/BookingExperienceStep";
import { BookingCareOptionsStep } from "@/components/booking/BookingCareOptionsStep";
import { BookingOwnerStep, type BookingOwnerDetails } from "@/components/booking/BookingOwnerStep";
import { BookingPaymentStep } from "@/components/booking/BookingPaymentStep";
import { BookingEstimateStep } from "@/components/booking/BookingEstimateStep";
import { nextIdempotencyKey } from "@/lib/booking-intent";
import { BookingConfirmStep } from "@/components/booking/BookingConfirmStep";
import { BookingGroupConfirmStep } from "@/components/booking/BookingGroupConfirmStep";
import { bookingDogsIntent, validateBookingDogs, type BookingDogService } from "@/lib/booking/dogs";
import { BookingConfirmationView } from "@/components/booking/BookingReviewStep";
import {
  bookingBackLinkClass,
  bookingNoticeClass,
  bookingPrimaryBtnClass,
  bookingSecondaryBtnClass,
} from "@/components/booking/booking-ui";
import { trackGoogleAdsBookingConversion } from "@/lib/google-ads";
import { createDraftBookingPet, isPersistedPetId } from "@/lib/booking-flow";
import { isLuxurySpaDay, SIGNATURE_BATH_ID } from "@/lib/service-catalog";
import type { SpaGoalId } from "@/lib/spa-goals";
import { createCustomerPet, updateCustomerPet } from "@/lib/pets/client";
import { mapPetProfileToWriteInput } from "@/lib/pets/map";
import { createClient } from "@/lib/supabase/client";
import type { PaymentMethodRecord } from "@/lib/payments/types";
import { toggleBookingServiceSelection } from "@/lib/booking/service-selection";
import { useBookingDraft } from "@/lib/booking/use-booking-draft";

const bathDialogClass =
  "fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md border border-gray-line bg-ivory p-6 text-ink backdrop:bg-ink/50 sm:p-8";

export function BookingFlow({
  initialReferralCode = "",
  showPrices = false,
  startAnother = false,
  surchargeBasisPoints = 0,
  savedContact = null,
}: {
  initialReferralCode?: string;
  showPrices?: boolean;
  startAnother?: boolean;
  surchargeBasisPoints?: number;
  savedContact?: Pick<BookingOwnerDetails, "firstName" | "lastName" | "email" | "phone"> | null;
}) {
  const [draftPet, setDraftPet] = useState<PetProfile>(() => createDraftBookingPet());
  const [selectedPet, setSelectedPet] = useState<PetProfile | null>(null);
  const [pendingDogs, setPendingDogs] = useState<PetProfile[]>([]);
  const [bookedDogs, setBookedDogs] = useState<BookingDogService[]>([]);
  const [savingDogs, setSavingDogs] = useState(false);
  const [dogsError, setDogsError] = useState<string | null>(null);
  const savingDogsRef = useRef(false);
  const [selectedService, setSelectedService] = useState<BookableService | null>(
    null,
  );
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [serviceConfirmed, setServiceConfirmed] = useState(false);
  const [careOptionsConfirmed, setCareOptionsConfirmed] = useState(false);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [addOnOptions, setAddOnOptions] = useState<Record<string, string>>({});
  const [spaGoals, setSpaGoals] = useState<SpaGoalId[]>([]);
  const [address, setAddress] = useState<ServiceAddress | null>(null);
  const [travelQuote, setTravelQuote] = useState<TravelQuote | null>(null);
  const [appointmentDate, setAppointmentDate] = useState<string | null>(null);
  const [appointmentTime, setAppointmentTime] = useState<string | null>(null);
  const [timePreference, setTimePreference] = useState<TimePreference | null>(
    null,
  );
  const [slotStartMinutes, setSlotStartMinutes] = useState<number | null>(null);
  const [owner, setOwner] = useState<BookingOwnerDetails | null>(null);
  const [estimateReviewed, setEstimateReviewed] = useState(false);
  const [ownerDraft, setOwnerDraft] = useState<BookingOwnerDetails | null>(null);
  const [addressDraft, setAddressDraft] = useState<ServiceAddress | null>(null);
  const [scheduleDraft, setScheduleDraft] = useState<{ date: string; minutes: number | null } | null>(null);
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodRecord | null>(
    null,
  );
  const [idempotency, setIdempotency] = useState<{
    intent: string;
    key: string;
  } | null>(null);
  const [upcoming, setUpcoming] = useState<AppointmentRecord[]>([]);
  const [checkingAppointments, setCheckingAppointments] = useState(!startAnother);
  const [dismissedUpcoming, setDismissedUpcoming] = useState(startAnother);
  const [reserved, setReserved] = useState(false);
  const [createdAppointment, setCreatedAppointment] =
    useState<AppointmentRecord | null>(null);
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [policiesSection, setPoliciesSection] = useState<
    BookingPolicySectionId | undefined
  >();
  const policiesTriggerRef = useRef<HTMLButtonElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const bathDialogRef = useRef<HTMLDialogElement>(null);
  const bathReminderDialogRef = useRef<HTMLDialogElement>(null);
  const weightLbs = selectedPet?.weightLbs;
  const canAddSignatureBath =
    weightLbs != null && isServiceAvailableForPet(SIGNATURE_BATH_ID, weightLbs);

  const draftStatus = useBookingDraft({
    dog: draftPet,
    selectedDog: selectedPet,
    pendingDogs,
    dogs: bookedDogs.map(({ service, ...dog }) => ({ ...dog, serviceId: service.id })),
    service: selectedService?.id ?? null,
    serviceConfirmed,
    careConfirmed: careOptionsConfirmed,
    addOns: selectedAddOnIds,
    options: addOnOptions,
    goals: spaGoals,
    address: addressDraft ?? address,
    schedule: scheduleDraft,
    owner: ownerDraft ?? owner,
    referralCode,
  }, (saved) => {
    if (Array.isArray(saved.pendingDogs)) setPendingDogs(saved.pendingDogs);
    if (saved.dog) setDraftPet(saved.dog);
    if (saved.selectedDog) setSelectedPet(saved.selectedDog);
    const service = saved.service ? findCatalogService(saved.service) : undefined;
    if (service) {
      setSelectedService(service);
      setServiceConfirmed(saved.serviceConfirmed === true);
      setCareOptionsConfirmed(saved.careConfirmed === true);
    }
    if (saved.dogs) setBookedDogs(saved.dogs.flatMap(({ serviceId, ...dog }) => {
      const service = findCatalogService(serviceId);
      return service ? [{ ...dog, service }] : [];
    }));
    if (saved.addOns) setSelectedAddOnIds(saved.addOns);
    if (saved.options) setAddOnOptions(saved.options);
    if (saved.goals) setSpaGoals(saved.goals);
    if (saved.address) setAddressDraft(saved.address);
    if (saved.schedule) setScheduleDraft(saved.schedule);
    if (saved.owner) setOwnerDraft(saved.owner);
    if (!initialReferralCode && saved.referralCode) setReferralCode(saved.referralCode);
  }, reserved, Boolean(owner));

  useEffect(() => {
    if (dismissedUpcoming || reserved) return;
    let active = true;
    fetchCustomerAppointments()
      .then((records) => {
        if (active) setUpcoming(records.filter(appointmentIsUpcoming));
      })
      .catch(() => {
        if (active) setUpcoming([]);
      })
      .finally(() => {
        if (active) setCheckingAppointments(false);
      });
    return () => { active = false; };
  }, [dismissedUpcoming, reserved]);

  useEffect(() => {
    if (!reserved && (dismissedUpcoming || upcoming.length === 0)) return;
    function refreshRestoredPage(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", refreshRestoredPage);
    return () => window.removeEventListener("pageshow", refreshRestoredPage);
  }, [reserved, dismissedUpcoming, upcoming.length]);

  function openPolicies(section?: BookingPolicySectionId) {
    setPoliciesSection(section);
    setPoliciesOpen(true);
  }

  function resetFromDog() {
    setSelectedService(null);
    setSelectionError(null);
    setServiceConfirmed(false);
    setCareOptionsConfirmed(false);
    setSelectedAddOnIds([]);
    setAddOnOptions({});
    setSpaGoals([]);
    setAddress(null);
    setTravelQuote(null);
    setAppointmentDate(null);
    setAppointmentTime(null);
    setTimePreference(null);
    setSlotStartMinutes(null);
    setOwner(null);
    setPaymentMethod(null);
  }

  function currentDogs() {
    if (!selectedPet || !selectedService) return bookedDogs;
    const previous = bookedDogs.find((dog) => dog.pet.id === selectedPet.id);
    const dog = { bookingKey: previous?.bookingKey ?? selectedPet.id, pet: selectedPet, service: selectedService, addOnIds: selectedAddOnIds, addOnOptions, spaGoals };
    return bookedDogs.some((current) => current.pet.id === selectedPet.id)
      ? bookedDogs.map((current) => current.pet.id === selectedPet.id ? dog : current)
      : [...bookedDogs, dog];
  }

  function handleAddDog() {
    if (!selectedPet || !selectedService) return;
    setBookedDogs(currentDogs());
    setDraftPet(createDraftBookingPet());
    setSelectedPet(null);
    resetFromDog();
    setDogsError(null);
  }

  async function handleCareContinue() {
    if (!selectedPet || !selectedService || savingDogsRef.current) return;
    if (pendingDogs.length) {
      setBookedDogs(currentDogs());
      handleDogContinue(pendingDogs);
      return;
    }
    savingDogsRef.current = true;
    setSavingDogs(true);
    setDogsError(null);
    const dogs = currentDogs();
    setBookedDogs([...dogs]);
    try {
      const errors = validateBookingDogs(dogs.map((dog) => dog.pet));
      const invalid = dogs.find((dog) => errors[dog.pet.id]);
      if (invalid) throw new Error(`${invalid.pet.name}: ${errors[invalid.pet.id]}`);
      let signedIn = false;
      try { signedIn = Boolean((await createClient().auth.getUser()).data.user); } catch { /* Guest drafts are kept until account creation. */ }
      if (signedIn) {
        for (const [index, dog] of dogs.entries()) {
          const input = mapPetProfileToWriteInput(dog.pet);
          if (isPersistedPetId(dog.pet.id)) delete input.groomingSchedule;
          const pet = isPersistedPetId(dog.pet.id)
            ? await updateCustomerPet(dog.pet.id, input)
            : await createCustomerPet(input);
          dogs[index] = { ...dog, pet };
          setBookedDogs([...dogs]);
          if (index === dogs.length - 1) { setSelectedPet(pet); setDraftPet(pet); }
        }
      }
      setCareOptionsConfirmed(true);
    } catch (error) {
      setDogsError(error instanceof Error ? error.message : "Could not save your dogs. Please try again.");
    } finally {
      savingDogsRef.current = false;
      setSavingDogs(false);
    }
  }

  function handleDogContinue([pet, ...remaining]: PetProfile[]) {
    if (!pet) return;
    if (bookedDogs.some((dog) => dog.pet.id === pet.id)) {
      throw new Error("This dog is already included in your visit. Please choose another dog.");
    }
    setPendingDogs(remaining);
    setDogsError(null);
    setDraftPet(pet);
    resetFromDog();
    setSelectedPet(pet);
  }

  function handleServiceSelect(service: BookableService, optionName?: string) {
    if (isCustomCreativeDesignSelection(service.id, optionName)) return;
    if (service.id === "hand-stripping" && selectedService?.id !== service.id) {
      bathDialogRef.current?.showModal();
      return;
    }
    applyServiceSelection(service, optionName);
  }

  function applyServiceSelection(service: BookableService, optionName?: string, addBath = false) {
    const removingHandStripping =
      service.id === "hand-stripping" && selectedService?.id === service.id;
    const next = toggleBookingServiceSelection({
      serviceId: selectedService?.id ?? "",
      addOnIds: removingHandStripping
        ? selectedAddOnIds.filter((id) => id !== SIGNATURE_BATH_ID)
        : selectedAddOnIds,
      addOnOptions,
    }, service, optionName);
    setSelectedService(getAddOnService(next.serviceId) ?? null);
    setSelectedAddOnIds(addBath ? [...next.addOnIds, SIGNATURE_BATH_ID] : next.addOnIds);
    setAddOnOptions(next.addOnOptions);
    setSelectionError(null);
    setServiceConfirmed(false);
    setCareOptionsConfirmed(false);
    if (!isLuxurySpaDay(next.serviceId)) setSpaGoals([]);
    setOwner(null);
    setPaymentMethod(null);
  }

  function confirmHandStripping(addBath: boolean) {
    const service = getAddOnService("hand-stripping");
    if (!service || (addBath && !canAddSignatureBath)) return;
    applyServiceSelection(service, undefined, addBath);
    bathReminderDialogRef.current?.close();
    bathDialogRef.current?.close();
  }

  function handleExperienceContinue() {
    if (!selectedService) {
      setSelectionError("Please select a primary service.");
      return;
    }
    const error = guestBookingSelectionError({ serviceId: selectedService.id, addOnIds: selectedAddOnIds, addOnOptions });
    if (error) { setSelectionError(error.message); return; }
    setSelectionError(null);
    setServiceConfirmed(true);
  }

  function toggleAddOn(id: string) {
    if (selectedAddOnIds.includes(id)) {
      setSelectedAddOnIds((prev) => prev.filter((x) => x !== id));
      setAddOnOptions((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    setSelectedAddOnIds((prev) => [...prev, id]);
    const addOn = getAddOnService(id);
    if (addOn?.options?.[0]) {
      setAddOnOptions((prev) => ({
        ...prev,
        [id]: addOn.options![0].name,
      }));
    }
  }

  function handleAddOnOptionChange(addOnId: string, optionName: string) {
    if (isCustomCreativeDesignSelection(addOnId, optionName)) return;
    setAddOnOptions((prev) => ({ ...prev, [addOnId]: optionName }));
    if (!selectedAddOnIds.includes(addOnId)) {
      setSelectedAddOnIds((prev) => [...prev, addOnId]);
    }
  }

  const bookingIntent =
    selectedPet &&
    selectedService &&
    address &&
    appointmentDate &&
    slotStartMinutes != null &&
    paymentMethod
      ? [
          bookingDogsIntent(bookedDogs),
          selectedService.id,
          [...selectedAddOnIds]
            .sort()
            .map((id) => `${id}=${addOnOptions[id] ?? ""}`)
            .join(","),
          address.street,
          address.city,
          address.state,
          address.zip,
          appointmentDate,
          slotStartMinutes,
          paymentMethod.id,
          [...spaGoals].sort().join(","),
        ].join("|")
      : "";

  useEffect(() => {
    if (!bookingIntent) return;
    setIdempotency((current) =>
      nextIdempotencyKey(current, bookingIntent, () => crypto.randomUUID()),
    );
  }, [bookingIntent]);

  const dogNumber = bookedDogs.filter(dog => dog.pet.id !== selectedPet?.id).length + 1;
  const dogCount = dogNumber + pendingDogs.length;
  const currentStep = reserved
    ? 7
    : !selectedPet
      ? 1
      : !serviceConfirmed || !careOptionsConfirmed
        ? 2
        : !address || !travelQuote || !appointmentDate || slotStartMinutes == null
          ? 3
          : !owner
            ? 4
            : !estimateReviewed
              ? 5
              : !paymentMethod
                ? 6
                : 7;

  useEffect(() => {
    if (reserved) {
      window.scrollTo(0, 0);
      return;
    }
    flowRef.current?.scrollIntoView({ block: "start" });
  }, [currentStep, selectedPet?.id, serviceConfirmed, reserved]);

  if (
    reserved &&
    selectedPet &&
    selectedService &&
    appointmentDate &&
    slotStartMinutes != null &&
    address
  ) {
    return (
      <BookingConfirmationView
        pet={selectedPet}
        dogServices={bookedDogs.length > 1 ? bookedDogs.map((dog) => ({
          petName: dog.pet.name,
          serviceName: [
            getServiceDisplayName(dog.service.id, dog.service.name),
            ...dog.addOnIds.map((id) => getAddOnService(id)?.name ?? id),
          ].join(" · "),
        })) : undefined}
        additionalPetNames={bookedDogs.filter((dog) => dog.pet.id !== selectedPet.id).map((dog) => dog.pet.name)}
        serviceName={bookedDogs.length > 1 ? bookedDogs.map((dog) => `${dog.pet.name}: ${getServiceDisplayName(dog.service.id, dog.service.name)}`).join(" · ") : getServiceDisplayName(
          selectedService.id,
          selectedService.name,
        ) + ((createdAppointment?.addOnIds ?? selectedAddOnIds).length ? " · " + (createdAppointment?.addOnIds ?? selectedAddOnIds).map((id) => getAddOnService(id)?.name ?? id).join(" · ") : "")}
        appointmentDate={appointmentDate}
        appointmentTime={
          createdAppointment?.appointmentTime ??
          appointmentTime ??
          ARRIVAL_WINDOW_PENDING_LABEL
        }
        address={address}
        appointmentStatus={createdAppointment?.status}
        appointmentId={createdAppointment?.id}
        bookAnotherHref={initialReferralCode ? "/book?new=1&ref=" + encodeURIComponent(initialReferralCode) : "/book?new=1"}
        celebrate
      />
    );
  }

  if (!dismissedUpcoming && checkingAppointments) {
    return <p role="status" className="text-center text-sm text-taupe">Checking upcoming appointments…</p>;
  }

  if (!dismissedUpcoming && upcoming.length > 0) {
    return (
      <section className="text-center" aria-labelledby="upcoming-bookings-heading">
        <h2 id="upcoming-bookings-heading" className="font-display text-3xl text-ink">
          Your Upcoming Appointments
        </h2>
        <ul className="mx-auto mt-6 max-w-lg space-y-3 text-left">
          {upcoming.map((appointment) => (
            <li key={appointment.id} className={bookingNoticeClass}>
              <p className="font-medium">{appointment.petName} · {appointment.serviceName}</p>
              <p className="mt-1">{appointment.appointmentDate} · {appointment.appointmentTime}</p>
              <p className="mt-1 text-taupe">{appointmentStatusLabel(appointment.status)}</p>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/account/bookings" className={bookingSecondaryBtnClass}>View Appointments</Link>
          <Link href="/contact" className={bookingSecondaryBtnClass}>Contact Us</Link>
        </div>
        <button type="button" className={bookingPrimaryBtnClass + " mt-4"} onClick={() => setDismissedUpcoming(true)}>
          Book for Another Pup
        </button>
      </section>
    );
  }

  return (
    <div ref={flowRef} className="mt-8 w-full min-w-0 scroll-mt-28 space-y-8">
      {draftStatus === "loading" && <p role="status">Opening your booking draft…</p>}
      {draftStatus === "error" && <p role="status">Your booking draft could not be saved. You can continue booking on this page.</p>}
      <BookingProgress currentStep={currentStep} skipContactDetails={Boolean(savedContact)} />

      {currentStep === 1 && draftStatus !== "loading" && (
        <BookingDogStep
          draftPet={draftPet}
          onDraftChange={(updates) => setDraftPet((current) => ({ ...current, ...updates }))}
          onResetDraft={() => setDraftPet(createDraftBookingPet())}
          picked={pendingDogs}
          onPick={setPendingDogs}
          excludedPetIds={bookedDogs.map((dog) => dog.pet.id)}
          onBack={bookedDogs.length ? () => {
            const dog = bookedDogs[bookedDogs.length - 1];
            setBookedDogs(bookedDogs.slice(0, -1));
            setSelectedPet(dog.pet); setDraftPet(dog.pet); setSelectedService(dog.service);
            setSelectedAddOnIds(dog.addOnIds); setAddOnOptions(dog.addOnOptions); setSpaGoals(dog.spaGoals);
            setServiceConfirmed(true); setCareOptionsConfirmed(false);
          } : undefined}
          onContinue={handleDogContinue}
        />
      )}

      {currentStep === 2 && selectedPet && dogCount > 1 && (
        <p role="status" className="mb-6 rounded-xl bg-ivory px-5 py-3 font-medium text-ink">
          Dog {dogNumber} of {dogCount} · {selectedPet.name}
        </p>
      )}

      {currentStep === 2 && selectedPet && !serviceConfirmed && (
        <>
          <BookingExperienceStep
            key={selectedPet.id}
            pet={selectedPet}
            selectedServiceId={selectedService?.id ?? null}
            selectedIds={[...(selectedService ? [selectedService.id] : []), ...selectedAddOnIds]}
            selectedOptions={addOnOptions}
            selectionError={selectionError}
            selectedOptionName={
              selectedService && isCreativeServiceSelection(selectedService)
                ? addOnOptions[selectedService.id] ?? null
                : null
            }
            showPrices={showPrices}
            onSelect={handleServiceSelect}
            onContinue={handleExperienceContinue}
            onBack={() => {
              setSelectedPet(null);
              if (isPersistedPetId(selectedPet.id)) {
                setPendingDogs([selectedPet, ...pendingDogs]);
                setDraftPet(createDraftBookingPet());
              } else {
                setDraftPet(selectedPet);
              }
              setBookedDogs((current) => current.filter((dog) => dog.pet.id !== selectedPet.id));
              resetFromDog();
            }}
          />
          <dialog
            ref={bathDialogRef}
            aria-labelledby="hand-stripping-bath-message"
            className={bathDialogClass}
          >
            <p id="hand-stripping-bath-message" className="font-body text-sm leading-relaxed">
              Bath is not included in Hand-stripping service. For the best grooming results, we recommend adding a bath.
            </p>
            {!canAddSignatureBath && (
              <p className="font-body mt-3 text-sm text-taupe">
                The Signature Bath is unavailable for {selectedPet.name} under our weight policy.
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                className={bookingPrimaryBtnClass}
                disabled={!canAddSignatureBath}
                onClick={() => confirmHandStripping(true)}
              >
                Yes, add Bath
              </button>
              <button
                type="button"
                className={bookingSecondaryBtnClass}
                onClick={() => bathReminderDialogRef.current?.showModal()}
              >
                No bath needed
              </button>
            </div>
          </dialog>
          <dialog
            ref={bathReminderDialogRef}
            aria-labelledby="hand-stripping-bath-reminder"
            className={bathDialogClass}
          >
            <p id="hand-stripping-bath-reminder" className="font-body text-sm leading-relaxed">
              If you are bathing {selectedPet.name} yourself, please do it <strong>AFTER</strong> the hand-stripping service.
            </p>
            <button
              type="button"
              className={`${bookingPrimaryBtnClass} mt-6`}
              onClick={() => confirmHandStripping(false)}
            >
              OK
            </button>
          </dialog>
        </>
      )}

      {currentStep === 2 &&
        selectedPet &&
        selectedService &&
        serviceConfirmed &&
        !careOptionsConfirmed && (
          <BookingCareOptionsStep
            key={selectedPet.id}
            pet={selectedPet}
            primaryService={selectedService}
            selectedIds={selectedAddOnIds}
            addOnOptions={addOnOptions}
            showPrices={showPrices}
            spaGoals={spaGoals}
            onSpaGoalsChange={setSpaGoals}
            onToggle={toggleAddOn}
            onOptionChange={handleAddOnOptionChange}
            onContinue={handleCareContinue}
            nextDogName={pendingDogs[0]?.name}
            onAddDog={pendingDogs.length ? undefined : handleAddDog}
            saving={savingDogs}
            saveError={dogsError}
            onBack={() => {
              setServiceConfirmed(false);
            }}
          />
        )}

      {currentStep === 3 && selectedPet && selectedService && (
        <BookingLocationTimeStep
          dogs={bookedDogs}
          pet={selectedPet}
          serviceId={selectedService.id}
          addOnIds={selectedAddOnIds}
          showPrices={showPrices}
          initialAddress={addressDraft ?? address}
          initialQuote={travelQuote}
          initialDate={scheduleDraft?.date ?? appointmentDate}
          initialSlotStartMinutes={scheduleDraft?.minutes ?? slotStartMinutes}
          onAddressDraftChange={setAddressDraft}
          onScheduleDraftChange={setScheduleDraft}
          onBack={() => {
            setCareOptionsConfirmed(false);
            setAppointmentDate(null);
            setAppointmentTime(null);
            setTimePreference(null);
            setSlotStartMinutes(null);
          }}
          onComplete={(addr, quote, date, time, preference, slotStart) => {
            setAddress(addr);
            setTravelQuote(quote);
            setAppointmentDate(date);
            setAppointmentTime(time);
            setTimePreference(preference);
            setSlotStartMinutes(slotStart);
            if (savedContact) {
              setOwner({
                ...savedContact,
                smsConsent: false,
                photoMarketingConsent: false,
                servicePoliciesConsent: false,
              });
              setEstimateReviewed(false);
              setPaymentMethod(null);
            }
          }}
        />
      )}

      {currentStep === 4 && selectedPet && travelQuote && (
        <BookingOwnerStep
          initial={
            ownerDraft ?? owner ?? {
              firstName: "",
              lastName: "",
              email: "",
              phone: "",
              smsConsent: false,
              photoMarketingConsent: false,
              servicePoliciesConsent: false,
            }
          }
          onBack={() => {
            setAppointmentDate(null);
            setAppointmentTime(null);
            setTimePreference(null);
            setSlotStartMinutes(null);
          }}
          onOpenPolicy={openPolicies}
          onDraftChange={setOwnerDraft}
          onComplete={(details) => {
            setEstimateReviewed(false);
            setPaymentMethod(null);
            setOwner(details);
          }}
        />
      )}

      {currentStep === 5 && travelQuote && (
        <BookingEstimateStep
          dogs={currentDogs()}
          distanceMiles={travelQuote.distanceMiles}
          onBack={() => {
            setOwner(null);
            if (savedContact) {
              setAppointmentDate(null);
              setAppointmentTime(null);
              setTimePreference(null);
              setSlotStartMinutes(null);
            }
          }}
          onContinue={() => setEstimateReviewed(true)}
        />
      )}

      {currentStep === 6 && owner ? (
        <BookingPaymentStep
          accountEmail={owner.email}
          surchargeBasisPoints={surchargeBasisPoints}
          initialPaymentMethodId={paymentMethod?.id ?? null}
          onBack={() => {
            setPaymentMethod(null);
            setEstimateReviewed(false);
          }}
          onComplete={(method) => {
            setOwner((current) =>
              current ? { ...current, servicePoliciesConsent: true } : current,
            );
            setPaymentMethod(method);
          }}
        />
      ) : null}

      {currentStep === 7 &&
        selectedPet &&
        selectedService &&
        address &&
        travelQuote &&
        appointmentDate &&
        slotStartMinutes != null &&
        owner &&
        paymentMethod && (bookedDogs.length > 1 ? (
          <BookingGroupConfirmStep
            dogs={bookedDogs}
            address={address}
            travelQuote={travelQuote}
            appointmentDate={appointmentDate}
            appointmentTime={appointmentTime ?? ARRIVAL_WINDOW_PENDING_LABEL}
            slotStartMinutes={slotStartMinutes}
            owner={owner}
            paymentMethod={paymentMethod}
            initialReferralCode={referralCode}
            idempotencyKey={idempotency?.key ?? ""}
            onBack={() => setPaymentMethod(null)}
            onDogsSaved={(dogs) => {
              const index = bookedDogs.findIndex((dog) => dog.pet.id === selectedPet.id);
              if (index >= 0) { setSelectedPet(dogs[index].pet); setDraftPet(dogs[index].pet); }
              setBookedDogs(dogs);
            }}
            onReserved={(appointment, dogs) => {
              const first = dogs[0];
              trackGoogleAdsBookingConversion(appointment.id);
              setSelectedPet(first.pet);
              setSelectedService(first.service);
              setCreatedAppointment(appointment);
              setReserved(true);
            }}
          />
        ) : (
          <BookingConfirmStep
            key={travelQuote.distanceMiles}
            pet={selectedPet}
            service={selectedService}
            addOnIds={selectedAddOnIds}
            addOnOptions={addOnOptions}
            spaGoals={spaGoals}
            address={address}
            travelQuote={travelQuote}
            appointmentDate={appointmentDate}
            appointmentTime={appointmentTime ?? ARRIVAL_WINDOW_PENDING_LABEL}
            slotStartMinutes={slotStartMinutes}
            owner={owner}
            paymentMethod={paymentMethod}
            initialReferralCode={referralCode}
            idempotencyKey={idempotency?.key ?? ""}
            onBack={() => setPaymentMethod(null)}
            onReserved={(appointment, pet) => {
              trackGoogleAdsBookingConversion(appointment.id);
              setSelectedPet(pet);
              setCreatedAppointment(appointment);
              setReserved(true);
            }}
          />
        ))}

      {currentStep <= 7 && (
        <div className="border-t border-gray-line/70 pt-6 text-center">
          {currentStep !== 6 && (
            <>
              <p className="font-body text-[13px] text-taupe">
                Additional care or travel fees may apply where necessary.
              </p>
              <button
                ref={policiesTriggerRef}
                type="button"
                onClick={() => openPolicies()}
                className={`${bookingBackLinkClass} mt-3`}
              >
                View Service Policies
              </button>
            </>
          )}
          <p className="font-body mt-4 text-sm text-ink">
            Need help?{" "}
            <Link href="/contact" className="text-ink underline">
              Contact the Atelier
            </Link>
          </p>
        </div>
      )}

      <BookingPoliciesModal
        open={policiesOpen}
        onClose={() => {
          setPoliciesOpen(false);
          setPoliciesSection(undefined);
        }}
        returnFocusRef={policiesTriggerRef}
        initialSection={policiesSection}
        showPrices={showPrices}
      />
    </div>
  );
}
