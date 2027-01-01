"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { captureBookingAttribution } from "@/lib/booking-attribution-client";

/** Capture first-party booking source without any network request. */
export function BookingAttributionCapture() {
  const pathname = usePathname();
  useEffect(() => { captureBookingAttribution(); }, [pathname]);
  return null;
}
