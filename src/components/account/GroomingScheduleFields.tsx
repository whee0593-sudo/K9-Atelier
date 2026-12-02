"use client";

import React from "react";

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
}: {
  value?: Partial<GroomingSchedule>;
  onChange: (value: Partial<GroomingSchedule>) => void;
  required?: boolean;
}) {
  const weekdays = value?.weekdays ?? [];

  return (
    <fieldset className="space-y-4">
      <legend className={bookingLabelClass}>Grooming Preferences{required ? " *" : ""}</legend>
      <label className="block">
        <span className={bookingLabelClass}>Frequency</span>
        <select
          className={bookingFieldClass}
          value={value?.frequency ?? ""}
          onChange={(event) => onChange({
            ...value,
            frequency: FREQUENCIES.find((frequency) => String(frequency) === event.target.value),
          })}
        >
          <option value="" disabled>Select frequency</option>
          {FREQUENCIES.map((frequency) => (
            <option key={frequency} value={frequency}>Every {frequency} weeks</option>
          ))}
        </select>
      </label>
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
