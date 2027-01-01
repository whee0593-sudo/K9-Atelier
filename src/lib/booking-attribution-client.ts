import {
  ATTRIBUTION_STORAGE_KEY, attributionFromEntry, chooseAttribution,
  parseBookingAttribution, type BookingAttribution,
} from "./booking-attribution";

let current: BookingAttribution | null = null;
let initialEntrySeen = false;

function privacyOptOut() {
  if (typeof window === "undefined") return true;
  const nav = window.navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1" ||
    (window as Window & { doNotTrack?: string }).doNotTrack === "1";
}

export function clearBookingAttribution() {
  current = null;
  try { window.localStorage.removeItem(ATTRIBUTION_STORAGE_KEY); } catch { /* disabled storage */ }
}

function eligiblePath() {
  if (typeof window === "undefined") return false;
  return !/^\/(?:admin|login|account|confirm-account|under-construction)(?:\/|$)/.test(window.location.pathname);
}

export function captureBookingAttribution(): BookingAttribution | null {
  if (!eligiblePath()) return null;
  if (privacyOptOut()) {
    clearBookingAttribution();
    initialEntrySeen = true;
    return null;
  }
  let stored: BookingAttribution | null = null;
  try {
    stored = parseBookingAttribution(JSON.parse(window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY) ?? "null"));
  } catch { /* browser storage unavailable */ }
  const previous = parseBookingAttribution(current) ?? stored;
  // document.referrer remains the first document entry even during client-side
  // navigation. Use it once so a completed booking cannot resurrect it.
  const entry = attributionFromEntry(window.location.href, initialEntrySeen ? "" : document.referrer);
  initialEntrySeen = true;
  current = chooseAttribution(entry, previous);
  try { window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(current)); } catch { /* fallback to memory */ }
  return current;
}
