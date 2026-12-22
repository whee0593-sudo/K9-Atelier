"use client";
import { useEffect, useState } from "react";
import { formatPaymentMethodLabel, type PaymentMethodRecord } from "@/lib/payments/types";
import { POLICY_SURCHARGE_TERMS } from "@/lib/charges/policy-surcharge-terms";
import { setPolicySurchargeConsent } from "@/lib/charges/policy-surcharge-client";
export function PolicySurchargeAuthorization({ methods }: { methods: PaymentMethodRecord[] }) {
  const [authorized, setAuthorized] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/booking/policy-surcharge-consent", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) { setAuthorized(data.authorized); setReady(true); }
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load authorization status."); });
    return () => controller.abort();
  }, []);
  async function save(agree: boolean) {
    setBusy(true); setError("");
    try {
      await setPolicySurchargeConsent(selected, agree);
      setAuthorized(current => agree ? [...new Set([...current, selected])] : current.filter(id => id !== selected));
      setAgreed(false);
    } catch { setError("Could not update your authorization. Please try again."); }
    finally { setBusy(false); }
  }
  if (!methods.length) return null;
  return <section className="mt-6 border-t border-lavender/40 pt-5 space-y-3 text-sm">
    <h3 className="font-medium text-ink">Saved-card surcharge authorization</h3>
    <p className="leading-relaxed text-text">{POLICY_SURCHARGE_TERMS}</p>
    <label className="block">Saved card
      <select className="mt-1 block w-full rounded-xl border border-lavender/40 bg-white px-3 py-2" value={selected} disabled={!ready || busy}
        onChange={e => { setSelected(e.target.value); setAgreed(false); }}>
        <option value="">Select a saved card</option>
        {methods.map(method => <option key={method.id} value={method.id}>{formatPaymentMethodLabel(method)}{authorized.includes(method.id) ? " — authorized" : ""}</option>)}
      </select>
    </label>
    {selected && authorized.includes(selected) ? <button type="button" disabled={busy} onClick={() => void save(false)} className="underline">Withdraw surcharge authorization</button> :
      selected ? <><label className="flex gap-2"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I agree to these terms for the selected card.</label>
      <button type="button" disabled={busy || !agreed} onClick={() => void save(true)} className="rounded-xl bg-gold px-4 py-2 text-white disabled:opacity-50">Save authorization</button></> : null}
    {error ? <p role="alert" className="text-red-700">{error}</p> : null}
  </section>;
}
