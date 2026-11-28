"use client";

import { useEffect, useMemo, useState } from "react";
import { Cormorant_Garamond, Jost, Playfair_Display } from "next/font/google";
import {
  getEarliestBookableDate,
  parseDateValue,
  toDateValue,
} from "@/lib/booking-slots";
import { formatMinutesLabel } from "@/lib/appointments/closures";
import styles from "./datetime-step.module.css";

const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-dt-playfair",
});

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["italic"],
  variable: "--font-dt-cormorant",
});

const jost = Jost({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-dt-jost",
});

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type AvailabilityDay = {
  date: string;
  available: boolean;
  slots: number[];
};

type Props = {
  compactHeader?: boolean;
  initialDate?: string | null;
  initialSlotStartMinutes?: number | null;
  days: AvailabilityDay[];
  loading?: boolean;
  assigning?: boolean;
  error?: string | null;
  onConfirmed: (date: string, slotStartMinutes: number) => void;
  onBack: () => void;
  onDraftChange?: (schedule: { date: string; minutes: number | null }) => void;
};

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function DateTimeStep({
  compactHeader = false,
  initialDate,
  initialSlotStartMinutes,
  days,
  loading = false,
  assigning = false,
  error,
  onConfirmed,
  onBack,
  onDraftChange,
}: Props) {
  const earliest = getEarliestBookableDate();
  const availability = useMemo(() => {
    const map = new Map<string, AvailabilityDay>();
    for (const day of days) map.set(day.date, day);
    return map;
  }, [days]);

  const [viewDate, setViewDate] = useState(() => {
    const base = initialDate
      ? parseDateValue(initialDate)
      : getEarliestBookableDate();
    return new Date(base.getFullYear(), base.getMonth(), 1, 12, 0, 0, 0);
  });

  const [selectedDate, setSelectedDate] = useState(initialDate ?? "");
  const [slotStart, setSlotStart] = useState<number | null>(
    initialSlotStartMinutes ?? null,
  );
  useEffect(() => {
    onDraftChange?.({ date: selectedDate, minutes: slotStart });
  }, [onDraftChange, selectedDate, slotStart]);

  const selectedDateObj = selectedDate ? parseDateValue(selectedDate) : null;
  const selectedAvailability = selectedDate
    ? availability.get(selectedDate)
    : undefined;
  const openSlots = selectedAvailability?.slots ?? [];

  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDay = new Date(year, month, 1, 12, 0, 0, 0);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ type: "empty" } | { type: "day"; date: Date }> = [];

    for (let i = 0; i < startOffset; i++) {
      cells.push({ type: "empty" });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ type: "day", date: new Date(year, month, d, 12, 0, 0, 0) });
    }

    return cells;
  }, [viewDate]);

  const prevMonthDisabled =
    viewDate.getFullYear() < earliest.getFullYear() ||
    (viewDate.getFullYear() === earliest.getFullYear() &&
      viewDate.getMonth() <= earliest.getMonth());

  function selectDate(date: Date) {
    const value = toDateValue(date);
    setSelectedDate(value);
    const next = availability.get(value);
    if (slotStart != null && !next?.slots.includes(slotStart)) {
      setSlotStart(null);
    }
  }

  function goPrevMonth() {
    setViewDate(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() - 1, 1, 12, 0, 0, 0),
    );
  }

  function goNextMonth() {
    setViewDate(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() + 1, 1, 12, 0, 0, 0),
    );
  }

  const canContinue =
    Boolean(selectedDate) &&
    slotStart != null &&
    openSlots.includes(slotStart) &&
    !assigning &&
    !loading;

  return (
    <div
      className={`${playfair.variable} ${cormorant.variable} ${jost.variable}`}
    >
      <div className={styles.card}>
        {!compactHeader && <h1 className={styles.title}>Select Date &amp; Time</h1>}
        <p className={styles.routeNote}>
          {!compactHeader && "Choose an available start time. "}Timing may vary due to weather or
          traffic. We will text you when we are on the way.
        </p>

        <div className={styles.monthNav}>
          <button
            type="button"
            aria-label="Previous month"
            onClick={goPrevMonth}
            disabled={prevMonthDisabled}
          >
            &#8249;
          </button>
          <span className={styles.monthLabel}>
            {MONTHS[viewDate.getMonth()]} {viewDate.getFullYear()}
          </span>
          <button type="button" aria-label="Next month" onClick={goNextMonth}>
            &#8250;
          </button>
        </div>

        <div className={styles.weekdays}>
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>

        <div className={styles.days}>
          {calendarDays.map((cell, index) => {
            if (cell.type === "empty") {
              return (
                <span
                  key={`empty-${index}`}
                  className={`${styles.dayButton} ${styles.dayButtonEmpty}`}
                  aria-hidden="true"
                />
              );
            }

            const { date } = cell;
            const value = toDateValue(date);
            const bookable = !loading && Boolean(availability.get(value)?.available);
            const selected =
              selectedDateObj != null && isSameDay(date, selectedDateObj);

            return (
              <button
                key={value}
                type="button"
                disabled={!bookable}
                onClick={() => selectDate(date)}
                className={`${styles.dayButton} ${
                  selected ? styles.dayButtonSelected : ""
                }`}
              >
                <span className={styles.dayNum}>{date.getDate()}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.rule} />

        <p className={styles.sectionLabel}>Start Time</p>
        <div className={styles.times}>
          {openSlots.length === 0 ? (
            <p className={styles.routeNote}>
              {selectedDate
                ? "No start times remain on this day."
                : "Select a date to see available hours."}
            </p>
          ) : (
            openSlots.map((start) => {
              const selected = slotStart === start;
              return (
                <button
                  key={start}
                  type="button"
                  onClick={() => setSlotStart(start)}
                  className={`${styles.timeButton} ${
                    selected ? styles.timeButtonSelected : ""
                  }`}
                >
                  <span className={styles.timeLabel}>
                    {formatMinutesLabel(start)}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {error ? <p className={styles.errorNote}>{error}</p> : null}

        <div className={styles.actions}>
          <button
            type="button"
            disabled={!canContinue}
            onClick={() => {
              if (slotStart == null) return;
              onConfirmed(selectedDate, slotStart);
            }}
            className={styles.continueBtn}
          >
            {assigning ? "Reserving time…" : "Continue"}
          </button>
          <button type="button" onClick={onBack} className={styles.backLink}>
            Back
          </button>
        </div>
      </div>
    </div>
  );
}
