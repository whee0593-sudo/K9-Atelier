"use client";

import Link from "next/link";
import { operationalVisits } from "@/lib/visits/operations";
import React, { useCallback, useEffect, useState } from "react";
import { AdminCalendar } from "@/components/admin/AdminCalendar";
import { AppointmentActionLinks } from "@/components/admin/AppointmentActionLinks";
import { VisitFeeControls } from "@/components/admin/VisitFeeControls";
import { formatStaffVisitTiming } from "@/lib/charges/hourly";
import { appointmentStatusLabel } from "@/lib/appointments/map";
import { adminAttributionLabel } from "@/lib/booking-attribution";
import type { AdminAppointmentRecord } from "@/lib/appointments/types";
import type { ChargeKind } from "@/lib/charges/types";
import { formatServiceAddress } from "@/lib/travel";

import type { DayClosureRecord } from "@/lib/appointments/closures";
import {
  formatHourLabel,
  listClosureHourOptions,
} from "@/lib/appointments/closures";

type ScheduleDay = {
  date: string;
  zoneId: string;
  zoneLabel: string;
  source: "staff" | "auto" | "weekly" | "open";
  appointmentCount: number;
  closure: DayClosureRecord | null;
};

type ZoneOption = { id: string; label: string };

function formatShortDate(iso: string): string {
  const date = new Date(iso.includes("T") ? iso : `${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function AppointmentReviewPanel({
  preview = false,
  previewToday = [],
}: {
  /** Skip the staff API and show the calendar shell. Used by tests. */
  preview?: boolean;
  /** Sample rows for the drive list when `preview` skips the staff API. */
  previewToday?: AdminAppointmentRecord[];
} = {}) {
  const [todayAppointments, setTodayAppointments] = useState<
    AdminAppointmentRecord[]
  >(previewToday);
  const [schedule, setSchedule] = useState<ScheduleDay[]>([]);
  const [zones, setZones] = useState<ZoneOption[]>([]);
  const [paidKinds, setPaidKinds] = useState<Record<string, ChargeKind[]>>({});
  const [loading, setLoading] = useState(!preview);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [arrivalDraft, setArrivalDraft] = useState<{ id: string; time: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calendarNonce, setCalendarNonce] = useState(0);

  const loadAppointments = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/appointments", {
        credentials: "include",
      });
      const body = (await response.json()) as {
        error?: string;
        today?: AdminAppointmentRecord[];
        schedule?: ScheduleDay[];
        zones?: ZoneOption[];
        paidKinds?: Record<string, ChargeKind[]>;
      };

      if (response.status === 401) {
        setError("Sign in with your team email to open the calendar.");
        return;
      }

      if (response.status === 403) {
        setError("Staff access required.");
        return;
      }

      if (!response.ok) {
        setError(body.error ?? "Could not load appointments.");
        return;
      }

      setTodayAppointments(body.today ?? []);
      setSchedule(body.schedule ?? []);
      setZones(body.zones ?? []);
      setPaidKinds(body.paidKinds ?? {});
    } catch {
      setError("Could not load appointments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (preview) return;
    void loadAppointments();
  }, [preview, loadAppointments]);

  async function sendEnRoute(appointmentId: string, estimatedArrivalTime: string) {
    if (!estimatedArrivalTime || busyId) return;
    setBusyId(appointmentId);
    setError(null);

    try {
      const response = preview ? null : await fetch(
        `/api/admin/appointments/${appointmentId}/en-route`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ estimatedArrivalTime }),
        },
      );
      if (response && !response.ok) {
        const body = (await response.json()) as { error?: string };
        setError(body.error ?? "Could not send on-the-way text.");
        return;
      }

      setArrivalDraft(null);
      setTodayAppointments((current) =>
        current.map((appointment) =>
          appointment.id === appointmentId || Boolean(appointment.visitId && appointment.visitId === current.find(row => row.id === appointmentId)?.visitId)
            ? { ...appointment, enRouteSmsSentAt: new Date().toISOString() }
            : appointment,
        ),
      );
    } catch {
      setError("Could not send on-the-way text.");
    } finally {
      setBusyId(null);
    }
  }

  async function setDayZone(date: string, zoneId: string) {
    setBusyId(date);
    setError(null);

    try {
      const response = await fetch("/api/admin/schedule", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, zoneId }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not update that day's area.");
        return;
      }
      await loadAppointments({ silent: true });
      setCalendarNonce((current) => current + 1);
    } catch {
      setError("Could not update that day's area.");
    } finally {
      setBusyId(null);
    }
  }

  async function setDayClosure(
    date: string,
    input: { clear?: boolean; closedAllDay?: boolean; closedHours?: number[] },
  ) {
    setBusyId(`closure-${date}`);
    setError(null);

    try {
      const response = await fetch("/api/admin/closures", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, ...input }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not update that day's availability.");
        return;
      }
      await loadAppointments({ silent: true });
      setCalendarNonce((current) => current + 1);
    } catch {
      setError("Could not update that day's availability.");
    } finally {
      setBusyId(null);
    }
  }

  function toggleClosedHour(day: ScheduleDay, hour: number) {
    const current = new Set(day.closure?.closedHours ?? []);
    if (current.has(hour)) current.delete(hour);
    else current.add(hour);
    const closedHours = [...current].sort((a, b) => a - b);
    if (closedHours.length === 0) {
      void setDayClosure(day.date, { clear: true });
      return;
    }
    void setDayClosure(day.date, {
      closedAllDay: false,
      closedHours,
    });
  }

  if (loading) {
    return (
      <p className="mt-8 text-sm text-text-muted">Loading calendar…</p>
    );
  }

  if (error && todayAppointments.length === 0 && schedule.length === 0) {
    return (
      <div className="mt-8 rounded-2xl border border-lavender/30 bg-cream p-6">
        <p className="text-sm text-text">{error}</p>
        {error.includes("Sign in") ? (
          <Link
            href="/login?next=/admin/appointments"
            className="mt-4 inline-block text-sm font-medium text-gold-dark underline"
          >
            Staff sign in
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => void loadAppointments()}
            className="mt-4 text-sm font-medium text-gold-dark underline"
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-6">
      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <AdminCalendar
        preview={preview}
        onAppointmentsChanged={() => void loadAppointments({ silent: true })}
        reloadToken={calendarNonce}
        between={
          <>
      <section>
        <h3 className="text-lg font-medium text-gold-dark">Today — drive order</h3>
        {todayAppointments.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-lavender/30 bg-cream p-8 text-center">
            <p className="text-sm text-text-muted">
              No appointments on today&apos;s calendar.
            </p>
          </div>
        ) : (
          <ul className="mt-4 space-y-4">
            {operationalVisits(todayAppointments).map(({ appointment, pets }) => {
              const busy = busyId === appointment.id;
              const customerLabel =
                appointment.customerName ??
                appointment.customerEmail ??
                "Unknown customer";
              const alreadySent = Boolean(appointment.enRouteSmsSentAt);

              return (
                <li
                  key={appointment.id}
                  className="rounded-2xl border border-lavender/30 bg-cream p-6"
                >
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <h3 className="font-medium text-gold-dark">{customerLabel}</h3>
                    {appointment.customerPhone ? <span className="text-sm text-text-muted">{appointment.customerPhone}</span> : null}
                    <span className="text-sm text-text-muted">{appointment.appointmentTime}</span>
                  </div>
                  <p className="mt-1 text-sm text-text-muted">
                    {formatServiceAddress({
                      street: appointment.addressStreet,
                      city: appointment.addressCity,
                      state: appointment.addressState,
                      zip: appointment.addressZip,
                    })}
                  </p>
                  <p className="mt-2 text-xs font-medium text-gold-dark">
                    {appointmentStatusLabel(appointment.status)}
                  </p>
                  {!preview ? <p className="mt-1 text-xs text-text-muted">Booking source: {adminAttributionLabel(appointment.bookingAttribution, appointment.staffCreated)}</p> : null}
                  <ul className="mt-3 space-y-1" aria-label="Pets and services">
                    {pets.map(pet => <li key={pet.id} className="text-sm text-text">{pet.petName} — {pet.serviceName}</li>)}
                  </ul>
                  <p className="mt-2 text-sm text-gold-dark">
                    {formatStaffVisitTiming(
                      appointment.serviceStartedAt,
                      appointment.serviceEndedAt,
                      appointment.timezone,
                    )}
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={busy || alreadySent || !appointment.customerPhone}
                      onClick={() => {
                        const start = appointment.scheduledStart;
                        const time = start == null ? "" :
                          `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
                        setArrivalDraft({ id: appointment.id, time });
                      }}
                      className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-cream transition hover:bg-gold-dark disabled:opacity-50"
                    >
                      {alreadySent
                        ? "On-the-way text sent"
                        : appointment.customerPhone
                          ? "Text: on the way"
                          : "No mobile number"}
                    </button>
                    {arrivalDraft?.id === appointment.id && !alreadySent ? (
                      <form
                        className="flex w-full flex-wrap items-end gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void sendEnRoute(appointment.id, arrivalDraft.time);
                        }}
                      >
                        <label className="grid gap-1 text-sm">
                          Estimated arrival time
                          <input
                            type="time"
                            required
                            value={arrivalDraft.time}
                            disabled={busy}
                            onChange={(event) => setArrivalDraft({ id: appointment.id, time: event.target.value })}
                            className="rounded-xl border border-lavender/40 bg-white px-3 py-2"
                          />
                        </label>
                        <button type="submit" disabled={busy || !arrivalDraft.time} className="rounded-xl bg-deep-lavender px-4 py-2 text-ivory disabled:opacity-50">
                          Send text
                        </button>
                        <button type="button" disabled={busy} onClick={() => setArrivalDraft(null)} className="px-3 py-2 text-sm underline">
                          Cancel
                        </button>
                      </form>
                    ) : null}
                    <AppointmentActionLinks
                      driveOrder
                      appointment={appointment}
                      preview={preview}
                      paidKinds={paidKinds[appointment.id] ?? []}
                      onChanged={() => void loadAppointments({ silent: true })}
                    />
                    <VisitFeeControls
                      appointmentId={appointment.id}
                      visitId={appointment.visitId ?? null}
                      appointmentDate={appointment.appointmentDate}
                      scheduledStart={appointment.scheduledStart}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <details>
        <summary className="cursor-pointer text-lg font-medium text-gold-dark">
          Route days
        </summary>
        {schedule.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">
            No upcoming bookable days yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-lavender/30 overflow-hidden rounded-2xl border border-lavender/30 bg-cream">
            {schedule.slice(0, 10).map((day) => {
              const busyZone = busyId === day.date;
              const busyClosure = busyId === `closure-${day.date}`;
              const sourceLabel =
                day.source === "staff"
                  ? "Staff"
                  : day.source === "auto"
                    ? "Auto"
                    : day.source === "weekly"
                      ? "Weekly default"
                      : "Open";
              const closedHours = new Set(day.closure?.closedHours ?? []);
              return (
                <li
                  key={day.date}
                  className="flex flex-col gap-3 px-4 py-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium text-gold-dark">
                        {formatShortDate(day.date)}
                      </p>
                      <p className="mt-1 text-xs text-text-muted">
                        {sourceLabel}
                        {day.appointmentCount > 0
                          ? ` · ${day.appointmentCount} booked`
                          : " · no bookings"}
                        {day.closure?.closedAllDay ? " · closed" : ""}
                      </p>
                    </div>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[16rem]">
                      <label className="sr-only" htmlFor={`zone-${day.date}`}>
                        Service area for {formatShortDate(day.date)}
                      </label>
                      <select
                        id={`zone-${day.date}`}
                        disabled={busyZone || busyClosure}
                        value={day.source === "open" ? "auto" : day.zoneId}
                        onChange={(event) =>
                          void setDayZone(day.date, event.target.value)
                        }
                        className="rounded-xl border border-lavender/40 bg-white px-3 py-2 text-sm text-text"
                      >
                        {zones.map((zone) => (
                          <option key={zone.id} value={zone.id}>
                            {zone.label}
                          </option>
                        ))}
                      </select>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyZone || busyClosure}
                          onClick={() =>
                            void setDayClosure(day.date, {
                              closedAllDay: true,
                            })
                          }
                          className={`rounded-full px-3 py-1 text-xs font-medium ${
                            day.closure?.closedAllDay
                              ? "bg-gold-dark text-white"
                              : "bg-lavender-light text-gold-dark"
                          }`}
                        >
                          Close day
                        </button>
                        <button
                          type="button"
                          disabled={busyZone || busyClosure || !day.closure}
                          onClick={() =>
                            void setDayClosure(day.date, { clear: true })
                          }
                          className="rounded-full bg-white px-3 py-1 text-xs font-medium text-text-muted ring-1 ring-lavender/40"
                        >
                          Open day
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {listClosureHourOptions().map((hour) => {
                      const closed =
                        Boolean(day.closure?.closedAllDay) ||
                        closedHours.has(hour);
                      return (
                        <button
                          key={hour}
                          type="button"
                          disabled={busyZone || busyClosure}
                          onClick={() => {
                            if (day.closure?.closedAllDay) {
                              void setDayClosure(day.date, {
                                closedAllDay: false,
                                closedHours: listClosureHourOptions().filter(
                                  (value) => value !== hour,
                                ),
                              });
                              return;
                            }
                            toggleClosedHour(day, hour);
                          }}
                          className={`rounded-full px-3 py-1 text-xs font-medium ${
                            closed
                              ? "bg-gold-dark/90 text-white"
                              : "bg-white text-text ring-1 ring-lavender/40"
                          }`}
                        >
                          {formatHourLabel(hour)}
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </details>
          </>
        }
      />

      <button
        type="button"
        onClick={() => void loadAppointments()}
        className="text-sm text-text-muted underline hover:text-text"
      >
        Refresh list
      </button>
    </div>
  );
}
