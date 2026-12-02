"use client";

import React, { useEffect, useState } from "react";
import { formatPrice } from "@/lib/business";
import { parseTravelFeeOverride } from "@/lib/visits/travel-fee";

export function VisitTravelFeeEditor({ appointmentId, preview = false, onSaved }: {
  appointmentId: string; preview?: boolean; onSaved?: () => void;
}) {
  const [data, setData] = useState<{ effective: number } | null>(null);
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const url = `/api/admin/appointments/${appointmentId}/travel-fee`;
  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    setData(null);
    setValue(null);
    setMessage("");
    void fetch(url, { credentials: "include", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not load travel fee.");
      setData(body);
    }).catch((error) => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [url, preview]);

  async function save() {
    if (busy || value === null) return;
    setMessage("");
    let override: number | null;
    try {
      if (!value.trim()) throw new Error("Enter a travel fee.");
      override = parseTravelFeeOverride(Number(value));
    } catch (error) { setMessage((error as Error).message); return; }
    setBusy(true);
    try {
      const response = await fetch(url, { method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ override }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not save travel fee.");
      setData(body);
      setValue(null);
      setMessage("Visit travel fee saved.");
      onSaved?.();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  if (preview) return <p className="mt-3 text-sm">Travel fee editing is available on saved visits.</p>;
  return <div className="mt-3">
    {data ? (
      <form className="flex flex-wrap items-center gap-2 text-sm" noValidate onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}>
        <span>Saved visit travel fee:</span>
        {value === null ? (
          <>
            <span>{formatPrice(data.effective)}</span>
            <button type="button" className="rounded-lg border px-3 py-1" onClick={() => {
              setMessage("");
              setValue(String(data.effective));
            }}>Edit</button>
          </>
        ) : (
          <>
            <label className="inline-flex items-center gap-1">
              $
              <input aria-label="Travel fee in dollars" type="number" min="0" max="5000" step="0.01"
                inputMode="decimal" autoFocus disabled={busy} value={value}
                onChange={(event) => setValue(event.target.value)} className="w-20 rounded-lg border px-2 py-1" />
            </label>
            <button type="submit" disabled={busy} className="rounded-lg border px-3 py-1">
              {busy ? "Saving…" : "Save"}
            </button>
          </>
        )}
      </form>
    ) : !message ? <p className="text-sm">Loading visit travel fee…</p> : null}
    {message ? <p className="mt-2 text-sm" role="status">{message}</p> : null}
  </div>;
}
