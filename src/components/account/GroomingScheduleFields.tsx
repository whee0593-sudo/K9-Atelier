"use client";

import React, { useState } from "react";

import { bookingFieldClass, bookingLabelClass } from "@/components/booking/booking-ui";
import {
  FREQUENCIES,
  WEEKDAYS,
  TIME_WINDOWS,
  type GroomingSchedule,
} from "@/lib/pets/grooming-schedule";

export function GroomingScheduleFields({
  value,
  onChange,
  required = false,
  disabled = false,
  onSaveCustom,
}: {
  value?: Partial<GroomingSchedule>;
  onChange: (value: Partial<GroomingSchedule>) => void;
  required?: boolean;
  disabled?: boolean;
  onSaveCustom?: (value: Partial<GroomingSchedule>) => void;
}) {
  const weekdays = value?.weekdays ?? [];
  const [draftFrequency, setDraftFrequency] = useState<string>();
  const [frequencyError, setFrequencyError] = useState(false);
  const customFrequency = draftFrequency ?? value?.customFrequency ?? "";

  function saveCustomFrequency() {
    const text = customFrequency.trim();
    if (!text) {
      setFrequencyError(true);
      return;
    }
    (onSaveCustom ?? onChange)({ ...value, frequency: "other", customFrequency: text });
    setDraftFrequency(undefined);
    setFrequencyError(false);
  }

  return (
    <fieldset className="space-y-4" disabled={disabled}>
      <legend className={bookingLabelClass}>Bath &amp; Grooming Preferences{required ? " *" : ""}</legend>
      <label className="block">
        <span className={bookingLabelClass}>Preferred Visit Frequency</span>
        <select
          className={bookingFieldClass}
          value={value?.frequency ?? ""}
          onChange={(event) => {
            const selection = event.target.value;
            setDraftFrequency(undefined);
            setFrequencyError(false);
            onChange({
              ...value,
              frequency: selection === "other"
                ? "other"
                : FREQUENCIES.find((frequency) => String(frequency) === selection),
              customFrequency: undefined,
            });
          }}
        >
          <option value="" disabled>Select frequency</option>
          {FREQUENCIES.map((frequency) => (
            <option key={frequency} value={frequency}>Every {frequency} weeks</option>
          ))}
          <option value="other">Other</option>
        </select>
      </label>
      {value?.frequency === "other" && (
        <div>
          <div className="flex items-end gap-2">
            <input
              type="text"
              className={`${bookingFieldClass} min-w-0 flex-1`}
              aria-label="Please specify your preferred frequency"
              aria-invalid={frequencyError}
              placeholder="Please specify your preferred frequency"
              value={customFrequency}
              onChange={(event) => {
                setDraftFrequency(event.target.value);
                setFrequencyError(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  saveCustomFrequency();
                }
              }}
            />
            <button
              type="button"
              className="min-h-[52px] shrink-0 rounded-xl bg-gold px-4 text-sm font-medium text-white disabled:opacity-60"
              onClick={saveCustomFrequency}
            >
              Save
            </button>
          </div>
          {frequencyError && (
            <p className="mt-1 text-sm text-red-800" role="alert">Please specify your preferred frequency.</p>
          )}
        </div>
      )}
      <fieldset>
        <legend className={bookingLabelClass}>Preferred weekdays</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {WEEKDAYS.map((day) => (
            <label key={day} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={weekdays.includes(day)}
                onChange={(event) => onChange({
                  ...value,
                  weekdays: event.target.checked
                    ? [...weekdays.filter((previous) => previous !== "any"), day]
                    : weekdays.filter((previous) => previous !== day),
                })}
              />
              {day}
            </label>
          ))}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={weekdays.includes("any")}
              onChange={(event) => onChange({ ...value, weekdays: event.target.checked ? ["any"] : [] })}
            />
            Any weekday works for me
          </label>
        </div>
      </fieldset>
      <label className="block">
        <span className={bookingLabelClass}>Preferred time</span>
        <select
          className={bookingFieldClass}
          value={value?.time ?? ""}
          onChange={(event) => onChange({
            ...value,
            time: TIME_WINDOWS.find(([id]) => id === event.target.value)?.[0],
          })}
        >
          <option value="" disabled>Select time</option>
          {TIME_WINDOWS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
    </fieldset>
  );
}
