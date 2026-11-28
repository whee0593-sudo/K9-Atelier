import React from "react";
import { smsMonthDays } from "@/lib/sms/inbox-calendar";

const months = Array.from({ length: 12 }, (_, month) =>
  new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" })
    .format(new Date(Date.UTC(2024, month, 1))),
);

export function SmsInboxCalendar({
  selected, today, markedDays, onSelect,
}: {
  selected: string;
  today: string;
  markedDays: ReadonlySet<string>;
  onSelect: (date: string) => void;
}) {
  const [year, month, selectedDay] = selected.split("-").map(Number);
  const currentYear = Number(today.slice(0, 4));
  const years = [...markedDays].map((date) => Number(date.slice(0, 4)));
  const firstYear = Math.min(currentYear - 1, year, ...years);
  const lastYear = Math.max(currentYear + 1, year, ...years);
  const { leading, count } = smsMonthDays(year, month - 1);

  function dayKey(nextYear: number, nextMonth: number, day: number) {
    return [nextYear, String(nextMonth).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
  }

  function changeMonth(nextYear: number, nextMonth: number) {
    const lastDay = smsMonthDays(nextYear, nextMonth - 1).count;
    onSelect(dayKey(nextYear, nextMonth, Math.min(selectedDay, lastDay)));
  }

  return (
    <div className="mt-3 max-w-md rounded-xl border border-lavender/40 bg-cream p-3">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="Month" value={month}
          className="rounded-lg border border-lavender/40 bg-white px-2 py-1"
          onChange={(event) => changeMonth(year, Number(event.target.value))}>
          {months.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
        </select>
        <select aria-label="Year" value={year}
          className="rounded-lg border border-lavender/40 bg-white px-2 py-1"
          onChange={(event) => changeMonth(Number(event.target.value), month)}>
          {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index)
            .map((value) => <option key={value}>{value}</option>)}
        </select>
        <button type="button" onClick={() => onSelect(today)}
          className="ml-auto px-2 py-1 font-medium text-gold-dark hover:underline">Today</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-text-muted">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) =>
          <span key={weekday}>{weekday}</span>,
        )}
        {Array.from({ length: leading }, (_, index) => <span key={`blank-${index}`} />)}
        {Array.from({ length: count }, (_, index) => {
          const day = index + 1;
          const date = dayKey(year, month, day);
          const marked = markedDays.has(date);
          return (
            <button key={date} type="button" onClick={() => onSelect(date)}
              aria-label={`${months[month - 1]} ${day}, ${year}${marked ? ", has texts" : ""}`}
              aria-current={date === today ? "date" : undefined} aria-pressed={date === selected}
              className="flex min-h-9 flex-col items-center justify-center gap-1 rounded-lg text-sm text-text hover:bg-lavender/20 aria-pressed:bg-lavender/40">
              {day}
              <span aria-hidden="true" className={`size-1.5 rounded-full ${marked ? "bg-purple-600" : ""}`} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
