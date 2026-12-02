"use client";

import { GroomingScheduleFields } from "@/components/account/GroomingScheduleFields";
import { isGroomingSchedule, type GroomingSchedule } from "@/lib/pets/grooming-schedule";
import { fixedPriceForService, type FixedServicePrices } from "@/lib/pets/fixed-prices";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { StaffBookingDatePicker } from "@/components/admin/StaffBookingDatePicker";
import { formatMinutesLabel } from "@/lib/appointments/closures";
import { formatPrice } from "@/lib/business";
import {
  CREATIVE_ACCENT_COLORING_ID,
  bookedServiceAmount,
  estimateServiceDurationMinutes,
  isAssessedOnSiteService,
  isCatalogAddOnId,
  isCustomCreativeDesignSelection,
  parseEnteredServicePrice,
  resolveAddOnCharges,
} from "@/lib/services";
import {
  selectableAddOnsForServiceIds,
  staffAddOnCarrierIndex,
} from "@/lib/staff/staff-appointment-drafts";
import {
  listStaffServiceChoices,
  parseStaffServiceSelection,
} from "@/lib/staff/service-choice";
import {
  fallbackStaffScheduleDays,
  selectableStaffDays,
  slotsForStaffDate,
  staffScheduleHint,
} from "@/lib/staff/book-for-customer-schedule";
import {
  bookingAddressKey,
  bookingProfileStatusCopy,
  formatBookingAddress,
  resolveBookingProfileQuery,
  type StaffBookingProfile,
  type StaffBookingProfileAddress,
  type StaffBookingProfilePet,
} from "@/lib/staff/customer-booking-profile";
import type { TravelQuote } from "@/lib/travel";
import { TravelFeeControl } from "@/components/admin/TravelFeeControl";
import { effectiveTravelFee, parseTravelFeeOverride } from "@/lib/visits/travel-fee";

type Prefill = {
  customerId?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
};

type FieldSource = "empty" | "saved" | "user";

type QuoteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; quote: TravelQuote & { lat: number; lon: number } }
  | { status: "error"; message: string };

type AvailabilityDay = {
  date: string;
  available: boolean;
  slots: number[];
  conflicts?: Record<string, string>;
};

type SuccessState = {
  mode: "invite" | "booking";
  confirmUrl: string;
  emailed: boolean;
  texted: boolean;
  fixedPricesSaved?: boolean;
  createdAccount: boolean;
  email: string;
  firstName: string;
  serviceName: string | null;
  appointmentDate: string | null;
  appointmentTime: string | null;
};

type PetDraft = {
  groomingSchedule?: Partial<GroomingSchedule>;
  groomingScheduleEdited?: boolean;
  fixedServicePrices?: FixedServicePrices;
  key: string;
  id: string | null;
  name: string;
  breed: string;
  weightLbs: string;
  serviceIds: string[];
  servicePrices: string[];
  addOnIds: string[];
  addOnOptions: Record<string, string>;
};

function createPetDraft(): PetDraft {
  const key =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `pet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    key,
    id: null,
    name: "",
    breed: "",
    weightLbs: "",
    serviceIds: [""],
    servicePrices: [""],
    addOnIds: [],
    addOnOptions: {},
  };
}

function petDraftFromSaved(pet: StaffBookingProfilePet): PetDraft {
  return {
    key: pet.id,
    groomingSchedule: pet.groomingSchedule,
    fixedServicePrices: pet.fixedServicePrices,
    id: pet.id,
    name: pet.name,
    breed: pet.breed,
    weightLbs: pet.weightLbs > 0 ? String(pet.weightLbs) : "",
    serviceIds: [""],
    servicePrices: [""],
    addOnIds: [],
    addOnOptions: {},
  };
}

function primaryServiceIds(serviceIds: string[]) {
  return serviceIds.flatMap((serviceId) => {
    const choice = parseStaffServiceSelection(serviceId);
    if (!choice || isCatalogAddOnId(choice.serviceId)) return [];
    return [choice.serviceId];
  });
}

function addOnAmountForRow(row: {
  weight: number | null;
  selected: { choice: { serviceId: string } }[];
  pet: PetDraft;
}) {
  if (row.weight == null || row.selected.length === 0) return 0;
  const serviceIds = row.selected.map((line) => line.choice.serviceId);
  const carrier = row.selected[staffAddOnCarrierIndex(serviceIds)];
  if (!carrier) return 0;
  return resolveAddOnCharges(
    carrier.choice.serviceId,
    row.pet.addOnIds,
    row.weight,
    row.pet.addOnOptions,
  ).reduce(
    (sum, charge) => sum + (charge.kind === "priced" ? charge.amount : 0),
    0,
  );
}

function keptAddOns(
  serviceIds: string[],
  addOnIds: string[],
  addOnOptions: Record<string, string>,
) {
  const allowed = new Set(
    selectableAddOnsForServiceIds(primaryServiceIds(serviceIds)).map(
      (service) => service.id,
    ),
  );
  const nextIds = addOnIds.filter((id) => allowed.has(id));
  const nextOptions: Record<string, string> = {};
  for (const id of nextIds) {
    const option = addOnOptions[id];
    if (option) nextOptions[id] = option;
  }
  return { addOnIds: nextIds, addOnOptions: nextOptions };
}

function serviceChoices(serviceIds: string[], index: number) {
  const taken = new Set(
    serviceIds.filter((serviceId, serviceIndex) => serviceIndex !== index && serviceId),
  );
  return listStaffServiceChoices(null).filter(
    (choice) => !taken.has(choice.value),
  );
}

function positiveWeight(weightLbs: string) {
  const weight = Number(weightLbs);
  return Number.isFinite(weight) && weight > 0 ? weight : null;
}

function petsFromProfile(profile: StaffBookingProfile | null | undefined) {
  if (!profile?.pets.length) return [createPetDraft()];
  return profile.pets.map(petDraftFromSaved);
}

const fieldClass =
  "mt-1 w-full rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm text-text";
const labelClass = "block text-sm font-medium text-text";

function preferredBookingDate(value: string | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

export function BookForCustomerForm({
  prefill,
  preview = false,
  initialProfile = null,
  initialDate,
  initialSlotStartMinutes = null,
  initialScheduleDays = null,
}: {
  prefill?: Prefill;
  preview?: boolean;
  initialProfile?: StaffBookingProfile | null;
  initialDate?: string;
  initialSlotStartMinutes?: number | null;
  initialScheduleDays?: AvailabilityDay[] | null;
}) {
  const initialAddress = initialProfile?.addresses[0] ?? null;
  const [editingPrice, setEditingPrice] = useState<string | null>(null);
  const [firstName, setFirstName] = useState(prefill?.firstName ?? "");
  const [lastName, setLastName] = useState(prefill?.lastName ?? "");
  const [email, setEmail] = useState(prefill?.email ?? "");
  const [phone, setPhone] = useState(prefill?.phone ?? "");
  const [notifyEmail, setNotifyEmail] = useState(Boolean(prefill?.email));
  const [notifySms, setNotifySms] = useState(Boolean(prefill?.phone) || !prefill?.email);
  const [pets, setPets] = useState<PetDraft[]>(() => petsFromProfile(initialProfile));
  const [petsSource, setPetsSource] = useState<FieldSource>(
    initialProfile?.pets.length ? "saved" : "empty",
  );
  const [street, setStreet] = useState(initialAddress?.street ?? "");
  const [city, setCity] = useState(initialAddress?.city ?? "");
  const [state, setState] = useState(initialAddress?.state?.trim() || "FL");
  const [zip, setZip] = useState(initialAddress?.zip ?? "");
  const [addressSource, setAddressSource] = useState<FieldSource>(
    initialAddress ? "saved" : "empty",
  );
  const [foundProfile, setFoundProfile] = useState<StaffBookingProfile | null>(
    initialProfile,
  );
  const [profileNote, setProfileNote] = useState<string | null>(() =>
    initialProfile ? bookingProfileStatusCopy(initialProfile) : null,
  );
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [selectedAddressKey, setSelectedAddressKey] = useState(
    initialAddress ? bookingAddressKey(initialAddress) : "",
  );
  const [savedQuoteRequest, setSavedQuoteRequest] =
    useState<StaffBookingProfileAddress | null>(initialAddress);
  const [quoteState, setQuoteState] = useState<QuoteState>({ status: "idle" });
  const [travelFeeOverride, setTravelFeeOverride] = useState<string | null>(null);
  const [days, setDays] = useState<AvailabilityDay[]>(() =>
    initialScheduleDays ?? fallbackStaffScheduleDays(),
  );
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityLoaded, setAvailabilityLoaded] = useState(preview);
  const pinnedDateRef = useRef(preferredBookingDate(initialDate));
  const [appointmentDate, setAppointmentDate] = useState(() =>
    preferredBookingDate(initialDate),
  );
  const [slotStartMinutes, setSlotStartMinutes] = useState(
    initialSlotStartMinutes != null ? String(initialSlotStartMinutes) : "",
  );
  const [conflictPrompt, setConflictPrompt] = useState<string | null>(null);
  const [verbalConsent, setVerbalConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SuccessState | null>(null);
  const [copied, setCopied] = useState(false);
  const petsSourceRef = useRef(petsSource);
  const addressSourceRef = useRef(addressSource);
  const foundProfileRef = useRef(foundProfile);
  const contactRef = useRef({ firstName, lastName, email, phone });
  const quotedAddressKeyRef = useRef("");
  petsSourceRef.current = petsSource;
  addressSourceRef.current = addressSource;
  foundProfileRef.current = foundProfile;
  contactRef.current = { firstName, lastName, email, phone };

  const petWeights = useMemo(
    () =>
      pets
        .map((pet) => positiveWeight(pet.weightLbs))
        .filter((weight): weight is number => weight != null),
    [pets],
  );
  const dogServices = useMemo(
    () =>
      pets.map((pet) => {
        const weight = positiveWeight(pet.weightLbs);
        const selected = pet.serviceIds.flatMap((serviceId, index) => {
          const choice = parseStaffServiceSelection(serviceId);
          if (!choice) return [];
          return [
            {
              choice,
              priceRaw: pet.servicePrices[index] ?? "",
            },
          ];
        });
        return { pet, weight, selected };
      }),
    [pets],
  );
  const everyDogServiceReady =
    dogServices.length > 0 &&
    dogServices.every((row) => row.selected.length > 0 && row.weight != null);
  const scheduleServiceId = everyDogServiceReady
    ? dogServices[0]?.selected[0]?.choice.serviceId ?? ""
    : "";
  const openDays = useMemo(() => selectableStaffDays(days), [days]);
  const openSlots = useMemo(
    () => slotsForStaffDate(days, appointmentDate),
    [days, appointmentDate],
  );
  const quoteReady = quoteState.status === "ready";
  const quoteLat = quoteReady ? quoteState.quote.lat : null;
  const quoteLon = quoteReady ? quoteState.quote.lon : null;
  const scheduleHint = staffScheduleHint({
    quoteReady: preview || quoteReady,
    hasService: preview || Boolean(scheduleServiceId),
    loading: availabilityLoading,
    error: availabilityError,
    daysLoaded: preview || availabilityLoaded,
    selectedDate: appointmentDate,
    availableDayCount: openDays.length,
    slotCount: openSlots.length,
  });

  const estimatedServiceTotal = everyDogServiceReady
    ? dogServices.reduce(
        (sum, row) =>
          sum +
          row.selected.reduce((serviceSum, line) => {
            const amount = parseEnteredServicePrice(line.priceRaw) ?? fixedPriceForService(row.pet.fixedServicePrices, line.choice.serviceId) ?? bookedServiceAmount(
              line.choice.service,
              row.weight!,
              line.choice.optionName,
              isCustomCreativeDesignSelection(
                line.choice.serviceId,
                line.choice.optionName,
              )
                ? parseEnteredServicePrice(line.priceRaw)
                : null,
            );
            return serviceSum + (amount ?? 0);
          }, 0) +
          addOnAmountForRow(row),
        0,
      )
    : null;
  const estimatedTotal =
    estimatedServiceTotal != null && quoteState.status === "ready"
      ? Math.round((estimatedServiceTotal + effectiveTravelFee(quoteState.quote.fee, travelFeeOverride === null ? null : Number(travelFeeOverride))) * 100) / 100
      : null;
  const visitDurations = useMemo(() => {
    if (!everyDogServiceReady) return [];
    return dogServices.flatMap((row) => {
      const serviceIds = row.selected.map((line) => line.choice.serviceId);
      const carrier = staffAddOnCarrierIndex(serviceIds);
      return row.selected.map((line, index) =>
        estimateServiceDurationMinutes(
          line.choice.serviceId,
          row.weight!,
          index === carrier ? row.pet.addOnIds : [],
        ),
      );
    });
  }, [dogServices, everyDogServiceReady]);
  const visitDurationKey = visitDurations.join(",");
  const selectedConflict = useMemo(() => {
    if (!appointmentDate || !slotStartMinutes) return null;
    const day = days.find((entry) => entry.date === appointmentDate);
    return day?.conflicts?.[slotStartMinutes] ?? null;
  }, [appointmentDate, days, slotStartMinutes]);

  function bookedServiceLabel() {
    const names = dogServices.flatMap((row) =>
      row.selected.map((line) => line.choice.label),
    );
    return names.length > 0 ? names.join(", ") : null;
  }

  function markPetsEdited() {
    petsSourceRef.current = "user";
    setPetsSource("user");
    setProfileNote(null);
  }

  function markAddressEdited() {
    addressSourceRef.current = "user";
    setAddressSource("user");
    setSelectedAddressKey("");
    setProfileNote(null);
  }

  function updatePet(
    key: string,
    field: "name" | "breed" | "weightLbs",
    value: string,
  ) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key) return pet;
        const next = { ...pet, [field]: value };
        return next;
      }),
    );
  }

  function updatePetService(key: string, index: number, serviceId: string) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key) return pet;
        const serviceIds = pet.serviceIds.map((currentId, serviceIndex) =>
          serviceIndex === index ? serviceId : currentId,
        );
        const servicePrices = pet.servicePrices.map((price, i) => i === index ? "" : price);
        const addOns = keptAddOns(serviceIds, pet.addOnIds, pet.addOnOptions);
        return { ...pet, serviceIds, servicePrices, ...addOns };
      }),
    );
    setAppointmentDate(pinnedDateRef.current);
    setSlotStartMinutes("");
  }

  function updatePetServicePrice(key: string, index: number, price: string) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key) return pet;
        const servicePrices = pet.servicePrices.map((currentPrice, serviceIndex) =>
          serviceIndex === index ? price : currentPrice,
        );
        return { ...pet, servicePrices };
      }),
    );
  }

  function addPetService(key: string) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key) return pet;
        return {
          ...pet,
          serviceIds: [...pet.serviceIds, ""],
          servicePrices: [...pet.servicePrices, ""],
        };
      }),
    );
  }

  function togglePetAddOn(key: string, addOnId: string) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key) return pet;
        const selected = pet.addOnIds.includes(addOnId);
        const addOnIds = selected
          ? pet.addOnIds.filter((id) => id !== addOnId)
          : [...pet.addOnIds, addOnId];
        const addOnOptions = { ...pet.addOnOptions };
        if (selected) delete addOnOptions[addOnId];
        return { ...pet, addOnIds, addOnOptions };
      }),
    );
  }

  function updatePetAddOnOption(key: string, addOnId: string, optionName: string) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key) return pet;
        const addOnOptions = { ...pet.addOnOptions };
        if (optionName) addOnOptions[addOnId] = optionName;
        else delete addOnOptions[addOnId];
        return { ...pet, addOnOptions };
      }),
    );
  }

  function removePetService(key: string, index: number) {
    markPetsEdited();
    setPets((current) =>
      current.map((pet) => {
        if (pet.key !== key || pet.serviceIds.length <= 1) return pet;
        return {
          ...pet,
          serviceIds: pet.serviceIds.filter(
            (_, serviceIndex) => serviceIndex !== index,
          ),
          servicePrices: pet.servicePrices.filter(
            (_, serviceIndex) => serviceIndex !== index,
          ),
        };
      }),
    );
    setAppointmentDate(pinnedDateRef.current);
    setSlotStartMinutes("");
  }

  function addPetRow() {
    markPetsEdited();
    setPets((current) => [...current, createPetDraft()]);
  }

  function removePetRow(key: string) {
    markPetsEdited();
    setPets((current) =>
      current.length <= 1 ? current : current.filter((pet) => pet.key !== key),
    );
  }

  function applySavedAddress(address: StaffBookingProfileAddress | null) {
    setStreet(address?.street ?? "");
    setCity(address?.city ?? "");
    setState(address?.state?.trim() || "FL");
    setZip(address?.zip ?? "");
    setSelectedAddressKey(address ? bookingAddressKey(address) : "");
    const nextSource = address ? "saved" : "empty";
    addressSourceRef.current = nextSource;
    setAddressSource(nextSource);
    setQuoteState({ status: "idle" });
    quotedAddressKeyRef.current = "";
    setSavedQuoteRequest(address ? { ...address } : null);
  }

  function fillFromProfile(profile: StaffBookingProfile, mode: "auto" | "force") {
    const sameCustomer =
      foundProfileRef.current?.customerId === profile.customerId;
    foundProfileRef.current = profile;
    setFoundProfile(profile);
    if (mode === "auto" && sameCustomer) return;

    const canReplacePets = petsSourceRef.current !== "user";
    const canReplaceAddress = addressSourceRef.current !== "user";
    const fillPets =
      (mode === "force" || canReplacePets) &&
      (profile.pets.length > 0 || canReplacePets);
    const fillAddress =
      (mode === "force" || canReplaceAddress) &&
      (profile.addresses.length > 0 || canReplaceAddress);

    if (fillPets) {
      setPets(petsFromProfile(profile));
      const nextSource = profile.pets.length ? "saved" : "empty";
      petsSourceRef.current = nextSource;
      setPetsSource(nextSource);
    }
    if (fillAddress) {
      applySavedAddress(profile.addresses[0] ?? null);
    }
    if (!contactRef.current.firstName.trim() && profile.firstName) {
      setFirstName(profile.firstName);
    }
    if (!contactRef.current.lastName.trim() && profile.lastName) {
      setLastName(profile.lastName);
    }
    if (!contactRef.current.email.trim() && profile.email) {
      setEmail(profile.email);
      setNotifyEmail(true);
    }
    if (!contactRef.current.phone.trim() && profile.phone) {
      setPhone(profile.phone);
      setNotifySms(true);
    }
    setProfileNote(
      bookingProfileStatusCopy({
        pets: fillPets ? profile.pets : [],
        addresses: fillAddress ? profile.addresses : [],
      }),
    );
  }

  function clearLoadedProfile() {
    if (!foundProfileRef.current && petsSourceRef.current !== "saved" && addressSourceRef.current !== "saved") {
      return;
    }
    foundProfileRef.current = null;
    setFoundProfile(null);
    setProfileNote(null);
    if (petsSourceRef.current === "saved") {
      setPets([createPetDraft()]);
      petsSourceRef.current = "empty";
      setPetsSource("empty");
    }
    if (addressSourceRef.current === "saved") {
      applySavedAddress(null);
    }
  }

  function chooseSavedAddress(key: string) {
    if (!key) {
      markAddressEdited();
      return;
    }
    const address = foundProfileRef.current?.addresses.find(
      (entry) => bookingAddressKey(entry) === key,
    );
    if (!address) return;
    applySavedAddress(address);
    setProfileNote(
      bookingProfileStatusCopy({
        pets: petsSourceRef.current === "saved" ? (foundProfileRef.current?.pets ?? []) : [],
        addresses: [address],
      }),
    );
  }

  async function quoteAddress(
    address: { street: string; city: string; state: string; zip: string },
    signal?: AbortSignal,
  ) {
    setError(null);
    setQuoteState({ status: "loading" });
    setDays(fallbackStaffScheduleDays());
    setAppointmentDate(pinnedDateRef.current);
    setSlotStartMinutes("");
    try {
      const response = await fetch("/api/travel-fee", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(address),
        signal,
      });
      const body = (await response.json()) as {
        error?: string;
        quote?: TravelQuote & { lat: number; lon: number };
      };
      if (!response.ok || !body.quote) {
        setQuoteState({
          status: "error",
          message: body.error ?? "Could not check that address.",
        });
        return false;
      }
      if (!body.quote.withinServiceArea) {
        setQuoteState({ status: "error", message: body.quote.summary });
        return false;
      }
      setQuoteState({ status: "ready", quote: body.quote });
      return true;
    } catch (quoteError) {
      if (signal?.aborted) return false;
      console.error("Book for customer travel quote failed:", quoteError);
      setQuoteState({
        status: "error",
        message: "Could not check that address.",
      });
      return false;
    }
  }

  function handleQuote() {
    return quoteAddress({ street, city, state, zip });
  }

  useEffect(() => {
    if (!appointmentDate || !slotStartMinutes) return;
    if (openSlots.some((slot) => String(slot) === slotStartMinutes)) return;
    setSlotStartMinutes("");
  }, [appointmentDate, openSlots, slotStartMinutes]);

  useEffect(() => {
    setConflictPrompt(null);
  }, [appointmentDate, slotStartMinutes, visitDurationKey]);

  useEffect(() => {
    if (preview || initialProfile) return;
    const query = resolveBookingProfileQuery({
      email,
      phone,
      prefillCustomerId: prefill?.customerId,
      prefillEmail: prefill?.email,
      prefillPhone: prefill?.phone,
    });
    if (!query) {
      setProfileLoading(false);
      clearLoadedProfile();
      return;
    }

    const controller = new AbortController();
    const delay = "customerId" in query ? 0 : 400;
    setProfileLoading(true);
    setProfileError(null);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if ("customerId" in query) params.set("customerId", query.customerId);
      else if ("email" in query) params.set("email", query.email);
      else params.set("phone", query.phone);
      void fetch(`/api/admin/customer-booking-profile?${params}`, {
        credentials: "include",
        signal: controller.signal,
      })
        .then(async (response) => {
          const body = (await response.json()) as {
            error?: string;
            profile?: StaffBookingProfile | null;
          };
          if (!response.ok) {
            throw new Error(
              body.error ??
                "Could not load saved pets and address for this customer.",
            );
          }
          return body.profile ?? null;
        })
        .then((profile) => {
          if (controller.signal.aborted) return;
          if (!profile) clearLoadedProfile();
          else fillFromProfile(profile, "auto");
        })
        .catch((loadError: unknown) => {
          if (controller.signal.aborted) return;
          console.error("Book for customer profile failed:", loadError);
          setProfileError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load saved pets and address for this customer.",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setProfileLoading(false);
        });
    }, delay);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // fillFromProfile and clearLoadedProfile read the latest draft through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    email,
    phone,
    prefill?.customerId,
    prefill?.email,
    prefill?.phone,
    preview,
    initialProfile,
  ]);

  useEffect(() => {
    if (preview || !savedQuoteRequest) return;
    const key = bookingAddressKey(savedQuoteRequest);
    if (quotedAddressKeyRef.current === key) return;
    const controller = new AbortController();
    void quoteAddress(savedQuoteRequest, controller.signal).then((ok) => {
      if (ok && !controller.signal.aborted) {
        quotedAddressKeyRef.current = key;
      }
    });
    return () => controller.abort();
    // quoteAddress is recreated each render and closes over the latest setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, savedQuoteRequest]);

  useEffect(() => {
    if (preview) return;
    if (
      quoteLat == null ||
      quoteLon == null ||
      !scheduleServiceId ||
      petWeights.length !== pets.length ||
      visitDurations.length === 0
    ) {
      setAvailabilityLoading(false);
      setAvailabilityLoaded(false);
      setAvailabilityError(null);
      setDays(fallbackStaffScheduleDays());
      return;
    }

    const controller = new AbortController();
    setAvailabilityLoading(true);
    setAvailabilityError(null);

    async function loadDays() {
      try {
        const params = new URLSearchParams({
          lat: String(quoteLat),
          lon: String(quoteLon),
          zip,
          durations: visitDurations.join(","),
        });
        if (pinnedDateRef.current) params.set("date", pinnedDateRef.current);
        const response = await fetch(
          `/api/admin/customer-bookings/availability?${params}`,
          {
            credentials: "include",
            signal: controller.signal,
          },
        );
        const body = (await response.json()) as {
          error?: string;
          days?: AvailabilityDay[];
        };
        if (!response.ok || !body.days) {
          setDays(fallbackStaffScheduleDays());
          setAvailabilityLoaded(true);
          return;
        }
        setDays(body.days);
        setAvailabilityLoaded(true);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Book for customer availability failed:", error);
        setDays(fallbackStaffScheduleDays());
        setAvailabilityLoaded(true);
      } finally {
        if (!controller.signal.aborted) {
          setAvailabilityLoading(false);
        }
      }
    }

    void loadDays();
    return () => controller.abort();
  }, [
    preview,
    quoteLat,
    quoteLon,
    scheduleServiceId,
    petWeights,
    pets.length,
    visitDurationKey,
    visitDurations,
    zip,
  ]);

  async function sendBooking(acknowledgeScheduleConflict: boolean) {
    setError(null);
    setCopied(false);

    try {
      if (travelFeeOverride === "") throw new Error("Enter a travel fee or restore automatic calculation.");
      parseTravelFeeOverride(travelFeeOverride === null ? null : Number(travelFeeOverride));
    } catch (error) {
      setError((error as Error).message);
      return;
    }
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedEmail && !trimmedPhone) {
      setError("Enter a customer email or mobile phone number.");
      return;
    }

    const filledPets = pets
      .map((pet) => ({
        id: pet.id,
        name: pet.name.trim(),
        groomingSchedule: pet.groomingScheduleEdited && isGroomingSchedule(pet.groomingSchedule) ? pet.groomingSchedule : undefined,
        breed: pet.breed.trim(),
        weightLbs: Number(pet.weightLbs),
        addOnIds: pet.addOnIds,
        addOnOptions: pet.addOnOptions,
        lines: pet.serviceIds
          .map((serviceId, index) => ({
            serviceId,
            price: parseEnteredServicePrice(pet.servicePrices[index] ?? ""),
          }))
          .filter((line) => line.serviceId),
      }))
      .filter(
        (pet) =>
          pet.name ||
          pet.breed ||
          (Number.isFinite(pet.weightLbs) && pet.weightLbs > 0),
      );
    const servicesReady =
      filledPets.length > 0 &&
      filledPets.every((pet) => pet.lines.length > 0);
    const missingCustomPrice = filledPets.some((pet) =>
      pet.lines.some((line) => {
        const choice = parseStaffServiceSelection(line.serviceId);
        return (
          choice != null &&
          isCustomCreativeDesignSelection(choice.serviceId, choice.optionName) &&
          line.price == null
        );
      }),
    );
    if (
      servicesReady &&
      appointmentDate &&
      slotStartMinutes &&
      missingCustomPrice
    ) {
      setError("Enter a price for Custom Creative Design.");
      return;
    }

    if (selectedConflict && !acknowledgeScheduleConflict) {
      setConflictPrompt(selectedConflict);
      return;
    }

    if (preview) {
      const inviteOnly =
        filledPets.length === 0 ||
        !servicesReady ||
        !appointmentDate ||
        !slotStartMinutes;
      setSuccess({
        mode: inviteOnly ? "invite" : "booking",
        confirmUrl: inviteOnly
          ? "https://k9atelier.com/book"
          : "https://k9atelier.com/confirm-account?token=preview",
        emailed: notifyEmail && Boolean(trimmedEmail),
        texted: notifySms && Boolean(trimmedPhone),
        createdAccount: Boolean(trimmedEmail),
        email: trimmedEmail,
        firstName,
        serviceName: bookedServiceLabel(),
        appointmentDate: appointmentDate || null,
        appointmentTime: slotStartMinutes
          ? formatMinutesLabel(Number(slotStartMinutes))
          : null,
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/customer-bookings", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingIntent: Boolean(servicesReady || appointmentDate || slotStartMinutes),
          firstName,
          travelFeeOverride: travelFeeOverride === null ? null : Number(travelFeeOverride),
          lastName,
          email: trimmedEmail,
          phone: trimmedPhone,
          notifyEmail,
          notifySms,
          verbalConsent,
          acknowledgeScheduleConflict,
          pets: filledPets.map((pet) => ({
            ...(pet.id ? { id: pet.id } : {}),
            name: pet.name,
            ...(pet.groomingSchedule ? { groomingSchedule: pet.groomingSchedule } : {}),
            breed: pet.breed,
            weightLbs: pet.weightLbs,
            ...(pet.lines.length > 0
              ? {
                  serviceIds: pet.lines.map((line) => line.serviceId),
                  servicePrices: pet.lines.map((line) => line.price),
                  addOnIds: pet.addOnIds,
                  addOnOptions: pet.addOnOptions,
                }
              : {}),
          })),
          appointmentDate: appointmentDate || undefined,
          slotStartMinutes: slotStartMinutes
            ? Number(slotStartMinutes)
            : undefined,
          address:
            street.trim() || city.trim() || state.trim() || zip.trim()
              ? { street, city, state, zip }
              : undefined,
        }),
      });
      const body = (await response.json()) as {
        error?: string;
        code?: string;
        mode?: "invite" | "booking";
        confirmUrl?: string;
        emailed?: boolean;
        texted?: boolean;
        fixedPricesSaved?: boolean;
        customer?: {
          email: string;
          firstName: string;
          createdAccount: boolean;
        };
        appointment?: {
          serviceName: string;
          appointmentDate: string;
          appointmentTime: string;
        } | null;
      };
      if (response.status === 409 && body.code === "schedule_conflict") {
        setConflictPrompt(
          body.error ??
            selectedConflict ??
            "This start time conflicts with the estimated schedule.",
        );
        return;
      }
      if (!response.ok || !body.confirmUrl || !body.customer) {
        throw new Error(body.error ?? "Could not send this booking link.");
      }
      if ((servicesReady || appointmentDate || slotStartMinutes) && (body.mode !== "booking" || !body.appointment)) {
        throw new Error("No appointment was created. Complete the dog, service, date, and start time, then try again.");
      }
      setSuccess({
        mode: body.mode === "booking" ? "booking" : "invite",
        confirmUrl: body.confirmUrl,
        emailed: body.emailed === true,
        texted: body.texted === true,
        fixedPricesSaved: body.fixedPricesSaved !== false,
        createdAccount: body.customer.createdAccount,
        email: body.customer.email,
        firstName: body.customer.firstName,
        serviceName: bookedServiceLabel() ?? body.appointment?.serviceName ?? null,
        appointmentDate: body.appointment?.appointmentDate ?? null,
        appointmentTime: body.appointment?.appointmentTime ?? null,
      });
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Could not send this booking link.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void sendBooking(false);
  }

  if (success) {
    const displayName = success.firstName.trim() || "the customer";
    return (
      <div className="rounded-2xl border border-lavender/30 bg-cream p-6">
        <h3 className="font-medium text-gold-dark">
          {success.mode === "invite" ? "Booking link ready — no appointment created" : "Appointment created"}
        </h3>
        <p className="mt-2 text-sm text-text">
          {success.mode === "invite"
            ? success.createdAccount
              ? `A customer account was started for ${displayName}. They can finish the required booking details from the link.`
              : `${displayName} can finish the required booking details from the link.`
            : success.createdAccount
              ? `A customer account was created for ${displayName}. The appointment is saved on the calendar and awaits their confirmation by reply C or Save & confirm appointment through the link.`
              : `This booking was added to ${displayName}'s existing account. It is saved on the calendar and awaits their confirmation by reply C or Save & confirm appointment through the link.`}
        </p>
        {success.mode === "booking" &&
        success.serviceName &&
        success.appointmentDate &&
        success.appointmentTime ? (
          <p className="mt-2 text-sm text-text-muted">
            {success.serviceName} on {success.appointmentDate} ·{" "}
            {success.appointmentTime}
          </p>
        ) : (
          <p className="mt-2 text-sm text-text-muted">
            The customer completes dog details, service, address, and schedule
            online.
          </p>
        )}
        <p className="mt-3 text-sm text-text-muted">
          {success.emailed
            ? `Email sent${success.email ? ` to ${success.email}` : ""}. `
            : "Email was not sent. "}
          {success.texted
            ? "A text was sent to their phone."
            : "A text was not sent."}
        </p>
        {success.fixedPricesSaved === false ? <p role="alert" className="text-sm text-red-700">Appointment created with your edited prices, but the dog’s fixed prices could not be saved. Please update them in the customer profile.</p> : null}
        {success.mode === "booking" && !success.texted ? (
          <p role="alert" className="mt-3 text-sm text-red-800">
            The appointment is saved, but the confirmation text was not sent. Contact the customer to request a reply C. Do not create the appointment again.
          </p>
        ) : null}
        <label className={`${labelClass} mt-5`} htmlFor="confirm-url">
          {success.mode === "invite"
            ? "Customer booking link"
            : "Customer confirmation link"}
        </label>
        <input
          id="confirm-url"
          readOnly
          value={success.confirmUrl}
          className={fieldClass}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-white hover:bg-gold-dark"
            onClick={() => {
              void navigator.clipboard.writeText(success.confirmUrl);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          <button
            type="button"
            className="rounded-xl border border-lavender/40 px-4 py-2 text-sm text-text-muted hover:text-text"
            onClick={() => setSuccess(null)}
          >
            Book another
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="space-y-8 rounded-2xl border border-lavender/30 bg-cream p-6"
    >
      <p className="text-sm text-text-muted">
        Only an email or mobile phone is required. Leave other fields blank and
        the customer can finish them from the booking link.
      </p>
      {profileLoading ? (
        <p className="text-sm text-text-muted">
          Loading saved pets and address…
        </p>
      ) : null}
      {profileError ? (
        <p className="text-sm text-red-800" role="alert">
          {profileError}
        </p>
      ) : null}
      {profileNote ? (
        <p className="text-sm text-text-muted">{profileNote}</p>
      ) : null}
      {foundProfile &&
      (foundProfile.pets.length > 0 || foundProfile.addresses.length > 0) &&
      (petsSource === "user" || addressSource === "user") ? (
        <button
          type="button"
          onClick={() => fillFromProfile(foundProfile, "force")}
          className="rounded-xl border border-lavender/40 px-4 py-2 text-sm text-text hover:border-gold/40"
        >
          Load saved pets and address
        </button>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="customer-first-name">
            First name
          </label>
          <input
            id="customer-first-name"
            className={fieldClass}
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="customer-last-name">
            Last name
          </label>
          <input
            id="customer-last-name"
            className={fieldClass}
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="customer-email">
            Email
          </label>
          <input
            id="customer-email"
            type="email"
            className={fieldClass}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (event.target.value.trim()) setNotifyEmail(true);
            }}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="customer-phone">
            Mobile phone
          </label>
          <input
            id="customer-phone"
            type="tel"
            className={fieldClass}
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              if (event.target.value.trim()) setNotifySms(true);
            }}
          />
          <p className="mt-1 text-xs text-text-muted">
            Provide email or phone (at least one).
          </p>
        </div>
      </section>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-text">
          Send booking link
        </legend>
        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={notifyEmail}
            onChange={(event) => setNotifyEmail(event.target.checked)}
          />
          Email
        </label>
        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={notifySms}
            onChange={(event) => setNotifySms(event.target.checked)}
          />
          Text message
        </label>
      </fieldset>

      <section className="space-y-4">
        {pets.map((pet, index) => {
          const nameId = `pet-name-${pet.key}`;
          const breedId = `pet-breed-${pet.key}`;
          const weightId = `pet-weight-${pet.key}`;
          return (
            <div key={pet.key} className="space-y-2">
              {pets.length > 1 ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-text-muted">
                    Dog {index + 1}
                  </p>
                  <button
                    type="button"
                    onClick={() => removePetRow(pet.key)}
                    className="text-sm text-text-muted hover:text-text"
                  >
                    Remove
                  </button>
                </div>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className={labelClass} htmlFor={nameId}>
                    Dog name
                  </label>
                  <input
                    id={nameId}
                    className={fieldClass}
                    value={pet.name}
                    onChange={(event) =>
                      updatePet(pet.key, "name", event.target.value)
                    }
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor={breedId}>
                    Breed
                  </label>
                  <input
                    id={breedId}
                    className={fieldClass}
                    value={pet.breed}
                    onChange={(event) =>
                      updatePet(pet.key, "breed", event.target.value)
                    }
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor={weightId}>
                    Weight (lbs)
                  </label>
                  <input
                    id={weightId}
                    type="number"
                    min="0.1"
                    step="0.1"
                    className={fieldClass}
                    value={pet.weightLbs}
                    onChange={(event) =>
                      updatePet(pet.key, "weightLbs", event.target.value)
                    }
                  />
                </div>
              </div>
              {!isGroomingSchedule(pet.groomingSchedule) && <p>Grooming preferences incomplete</p>}
              <GroomingScheduleFields
                value={pet.groomingSchedule}
                onChange={(groomingSchedule) => setPets((current) => current.map((item) =>
                  item.key === pet.key ? { ...item, groomingSchedule, groomingScheduleEdited: true } : item
                ))}
              />
              <div className="space-y-3">
                {pet.serviceIds.map((serviceId, serviceIndex) => {
                  const serviceFieldId = `pet-service-${pet.key}-${serviceIndex}`;
                  const priceFieldId = `pet-service-price-${pet.key}-${serviceIndex}`;
                  const choices = serviceChoices(
                    pet.serviceIds,
                    serviceIndex,
                  );
                  const selectedChoice = parseStaffServiceSelection(serviceId);
                  const displayedPrice = selectedChoice ? fixedPriceForService(pet.fixedServicePrices, selectedChoice.serviceId) ?? bookedServiceAmount(selectedChoice.service, positiveWeight(pet.weightLbs) ?? 0, selectedChoice.optionName) : null;
                  return (
                    <div key={serviceFieldId} className="flex items-end gap-3">
                      <div className="w-1/2">
                        <label className={labelClass} htmlFor={serviceFieldId}>
                          Service
                        </label>
                        <select
                          id={serviceFieldId}
                          className={fieldClass}
                          value={
                            choices.some((choice) => choice.value === serviceId)
                              ? serviceId
                              : ""
                          }
                          onChange={(event) =>
                            updatePetService(
                              pet.key,
                              serviceIndex,
                              event.target.value,
                            )
                          }
                        >
                          <option value="">Select a service</option>
                          {choices.map((choice) => (
                            <option key={choice.value} value={choice.value}>
                              {choice.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      {selectedChoice ? (
                        <div className="w-28 shrink-0">
                          <label className={labelClass} htmlFor={priceFieldId}>Price ($)</label>
                          <input id={priceFieldId} aria-label={selectedChoice.label + " price for " + (pet.name || "dog")}
                            type="number" min="0" max="5000" step="0.01" inputMode="decimal" className={fieldClass}
                            value={editingPrice === priceFieldId ? pet.servicePrices[serviceIndex] ?? "" : pet.servicePrices[serviceIndex] || (displayedPrice ?? "")}
                            placeholder="Enter price"
                            onFocus={(event) => { setEditingPrice(priceFieldId); updatePetServicePrice(pet.key, serviceIndex, event.target.value); event.target.select(); }}
                            onBlur={() => setEditingPrice(null)}
                            onChange={(event) => updatePetServicePrice(pet.key, serviceIndex, event.target.value)} />
                        </div>
                      ) : null}
                      {pet.serviceIds.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => removePetService(pet.key, serviceIndex)}
                          className="shrink-0 rounded-xl border border-lavender/40 px-4 py-2.5 text-sm text-text hover:border-gold/40"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => addPetService(pet.key)}
                  className="rounded-xl border border-lavender/40 px-4 py-2 text-sm text-text hover:border-gold/40"
                >
                  Add service
                </button>
                {(() => {
                  const addOnChoices = selectableAddOnsForServiceIds(
                    primaryServiceIds(pet.serviceIds),
                  );
                  if (addOnChoices.length === 0) return null;
                  const weight = positiveWeight(pet.weightLbs);
                  return (
                    <details className="rounded-xl border border-lavender/30 px-4 py-3">
                      <summary className="cursor-pointer text-sm font-medium text-text">
                        Add-on care for this dog
                      </summary>
                      <fieldset aria-label="Add-on care for this dog" className="mt-3 space-y-3">
                        <p className="text-sm text-text-muted">
                          Saved on this dog only. The visit still has one arrival
                          time and one travel fee.
                        </p>
                        {addOnChoices.map((addOn) => {
                          const checked = pet.addOnIds.includes(addOn.id);
                          const charge =
                            checked && weight != null
                              ? resolveAddOnCharges(
                                  primaryServiceIds(pet.serviceIds)[0] ?? "",
                                  [addOn.id],
                                  weight,
                                  pet.addOnOptions,
                                )[0]
                              : null;
                          const priceLabel =
                            charge?.kind === "priced"
                              ? formatPrice(charge.amount)
                              : null;
                          return (
                            <div key={addOn.id}>
                              <label className="flex items-start gap-3 text-sm text-text">
                                <input
                                  type="checkbox"
                                  className="mt-1"
                                  checked={checked}
                                  onChange={() => togglePetAddOn(pet.key, addOn.id)}
                                />
                                <span>
                                  {addOn.name}
                                  {priceLabel ? ` · ${priceLabel}` : ""}
                                  {isAssessedOnSiteService(addOn)
                                    ? " · Quoted at the visit"
                                    : ""}
                                </span>
                              </label>
                              {checked &&
                              addOn.id === CREATIVE_ACCENT_COLORING_ID &&
                              addOn.options?.length ? (
                                <label className={`${labelClass} mt-3 ml-7 block`}>
                                  Color option
                                  <select
                                    className={fieldClass}
                                    value={pet.addOnOptions[addOn.id] ?? ""}
                                    onChange={(event) =>
                                      updatePetAddOnOption(
                                        pet.key,
                                        addOn.id,
                                        event.target.value,
                                      )
                                    }
                                  >
                                    <option value="">Select an option</option>
                                    {addOn.options.map((option) => (
                                      <option key={option.name} value={option.name}>
                                        {option.name}
                                        {option.priceFrom != null
                                          ? ` · ${formatPrice(option.priceFrom)}`
                                          : ""}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              ) : null}
                            </div>
                          );
                        })}
                      </fieldset>
                    </details>
                  );
                })()}
              </div>
            </div>
          );
        })}
        <div>
          <button
            type="button"
            onClick={addPetRow}
            className="rounded-xl border border-lavender/40 px-4 py-2 text-sm text-text hover:border-gold/40"
          >
            Add
          </button>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <p className="text-sm text-text-muted sm:col-span-2">Address is optional when creating the appointment. If it is missing or incomplete, the customer will be asked to add it using their confirmation link. Travel will be calculated then.</p>
        {foundProfile && foundProfile.addresses.length > 1 ? (
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="saved-address">
              Saved addresses
            </label>
            <select
              id="saved-address"
              className={fieldClass}
              value={
                foundProfile.addresses.some(
                  (address) => bookingAddressKey(address) === selectedAddressKey,
                )
                  ? selectedAddressKey
                  : ""
              }
              onChange={(event) => chooseSavedAddress(event.target.value)}
            >
              <option value="">Custom address</option>
              {foundProfile.addresses.map((address) => {
                const key = bookingAddressKey(address);
                return (
                  <option key={key} value={key}>
                    {formatBookingAddress(address)}
                  </option>
                );
              })}
            </select>
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="address-street">
            Street
          </label>
          <input
            id="address-street"
            className={fieldClass}
            value={street}
            onChange={(event) => {
              markAddressEdited();
              setStreet(event.target.value);
            }}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="address-city">
            City
          </label>
          <input
            id="address-city"
            className={fieldClass}
            value={city}
            onChange={(event) => {
              markAddressEdited();
              setCity(event.target.value);
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass} htmlFor="address-state">
              State
            </label>
            <input
              id="address-state"
              className={fieldClass}
              value={state}
              onChange={(event) => {
                markAddressEdited();
                setState(event.target.value);
              }}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="address-zip">
              ZIP
            </label>
            <input
              id="address-zip"
              className={fieldClass}
              value={zip}
              onChange={(event) => {
                markAddressEdited();
                setZip(event.target.value);
              }}
            />
          </div>
        </div>
      </section>

      <div>
        <button
          type="button"
          onClick={() => void handleQuote()}
          className="rounded-xl border border-lavender/40 px-4 py-2 text-sm text-text hover:border-gold/40"
        >
          {quoteState.status === "loading" ? "Checking address…" : "Check service area"}
        </button>
        {quoteState.status === "ready" ? (
          <>
            <p className="mt-2 text-sm text-text-muted">{quoteState.quote.summary}</p>
            <TravelFeeControl automatic={quoteState.quote.fee} value={travelFeeOverride}
              onChange={setTravelFeeOverride} disabled={submitting} />
          </>
        ) : null}
        {quoteState.status === "error" ? (
          <p className="mt-2 text-sm text-red-800" role="alert">
            {quoteState.message}
          </p>
        ) : null}
      </div>

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="appointment-date">
            Date
          </label>
          <StaffBookingDatePicker
            id="appointment-date"
            value={appointmentDate}
            openDates={openDays.map((day) => day.date)}
            preview={preview}
            onChange={(date) => {
              pinnedDateRef.current =
                date === preferredBookingDate(initialDate) ? date : "";
              setAppointmentDate(date);
              setSlotStartMinutes("");
            }}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="appointment-slot">
            Start time
          </label>
          <select
            id="appointment-slot"
            className={fieldClass}
            value={slotStartMinutes}
            onChange={(event) => setSlotStartMinutes(event.target.value)}
            disabled={availabilityLoading}
          >
            <option value="">
              {availabilityLoading ? "Loading times…" : "Select a time"}
            </option>
            {openSlots.map((slot) => {
              const conflict = days.find((day) => day.date === appointmentDate)
                ?.conflicts?.[String(slot)];
              return (
                <option key={slot} value={slot}>
                  {formatMinutesLabel(slot)}
                  {conflict ? " — schedule conflict" : ""}
                </option>
              );
            })}
          </select>
          {selectedConflict && !conflictPrompt ? (
            <p className="mt-2 text-sm text-text" role="status">
              {selectedConflict} You can still book this time.
            </p>
          ) : null}
          {availabilityError ? (
            <p className="mt-2 text-sm text-red-800" role="alert">
              {availabilityError}
            </p>
          ) : null}
          {scheduleHint ? (
            <p className="mt-2 text-sm text-text-muted">{scheduleHint}</p>
          ) : null}
        </div>
        {estimatedTotal != null ? (
          <div className="text-sm text-text-muted">
            <p>Estimated total: from {formatPrice(estimatedTotal)}</p>
          </div>
        ) : null}
      </section>

      <label className="flex items-start gap-2 text-sm text-text">
        <input
          type="checkbox"
          className="mt-1"
          checked={verbalConsent}
          onChange={(event) => setVerbalConsent(event.target.checked)}
        />
        The customer agreed by phone or in person to the cancellation, payment,
        photo, and text-message policies, and to receive this booking link.
      </label>

      {conflictPrompt ? (
        <div
          className="rounded-xl border border-gold/50 bg-cream px-4 py-3 text-sm text-text"
          role="alert"
        >
          <p className="font-medium text-gold-dark">Book this time anyway?</p>
          <p className="mt-2">{conflictPrompt}</p>
          <p className="mt-2 text-text-muted">
            Confirming keeps this start time and schedules each service back to
            back.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void sendBooking(true)}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-white hover:bg-gold-dark disabled:opacity-60"
            >
              {submitting ? "Sending…" : "Book anyway"}
            </button>
            <button
              type="button"
              className="text-sm text-gold-dark hover:underline"
              onClick={() => setConflictPrompt(null)}
            >
              Choose another time
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="text-sm text-red-800" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {conflictPrompt ? null : (
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-gold px-6 py-2.5 text-sm font-medium text-white hover:bg-gold-dark disabled:opacity-60"
          >
            {submitting ? "Sending…" : everyDogServiceReady || appointmentDate || slotStartMinutes ? "Create appointment" : "Send booking link"}
          </button>
        )}
        <Link href="/admin/pets" className="text-sm text-gold-dark hover:underline">
          Back to customers
        </Link>
      </div>
    </form>
  );
}
