import Link from "next/link";
import { BookingPaymentNotice } from "@/components/booking/BookingPaymentStep";
import { getOwnerSession } from "@/lib/staff/auth";
import { readSurchargeRate, readActiveSurchargeRate, saveSurchargeRate } from "@/lib/charges/surcharge-settings";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({ searchParams }: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const session = await getOwnerSession();
  if ("error" in session) redirect("/admin");
  const rate = await readSurchargeRate();
  const activeRate = await readActiveSurchargeRate();
  const query = await searchParams;
  async function save(formData: FormData) {
    "use server";
    const owner = await getOwnerSession();
    if ("error" in owner) redirect("/admin");
    const value = String(formData.get("rate") ?? "");
    if (!/^\d+(?:\.\d{1,2})?$/.test(value)) redirect("/admin/settings?error=1");
    const bps = Math.round(Number(value) * 100);
    if (bps < 0 || bps > 300) redirect("/admin/settings?error=1");
    try { await saveSurchargeRate(bps); } catch { redirect("/admin/settings?error=1"); }
    redirect("/admin/settings?saved=1");
  }
  return (
    <section>
      <h2 className="text-2xl font-semibold text-gold-dark">Settings</h2>
      <form action={save} className="mt-8 max-w-xl space-y-5 rounded-2xl border border-lavender/30 bg-cream p-6">
        <h3 className="font-semibold text-ink">Credit Card Surcharge</h3>
        <p className="text-sm text-text">Live collection: {activeRate ? `enabled at ${activeRate / 100}%` : "disabled pending verification of permitted rates and payment integration."}</p>
        <label className="block text-sm text-text">
          Surcharge Rate (%)
          <input name="rate" type="number" min="0" max="3" step="0.01" required defaultValue={(rate / 100).toFixed(2)}
            className="mt-2 block w-full rounded-xl border border-lavender/40 bg-white px-4 py-3" />
        </label>
        <p className="text-sm text-text-muted">The configured rate controls the checkout preview and live collection once activated. It cannot exceed 3% or the approved cost of acceptance when live collection is enabled.</p>
        {query.saved === "1" && <p role="status" className="text-sm text-text">Rate saved.</p>}
        {query.error === "1" && <p role="alert" className="text-sm text-text">Could not save the rate. Enter a value from 0 to 3%.</p>}
        <button className="rounded-xl bg-gold px-6 py-2.5 text-sm font-medium text-white" type="submit">Save</button>
      </form>
      <div className="mt-8 max-w-xl rounded-2xl border border-lavender/30 bg-cream p-6">
        <h3 className="font-semibold text-ink">Preview before activation</h3>
        <BookingPaymentNotice surchargeBasisPoints={rate} />
        <Link href="/admin/collect/preview?step=pay" className="mt-5 inline-block underline text-sm text-ink">Open simulated checkout</Link>
      </div>
    </section>
  );
}
