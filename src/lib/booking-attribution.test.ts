import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  ATTRIBUTION_TTL_MS, attributionFromEntry, chooseAttribution,
  classifyAttribution, parseBookingAttribution, adminAttributionLabel,
} from "./booking-attribution";

const base = "https://k9atelier.com/gallery";
const now = 1798824000000;
const entry = (query = "", ref = "") => attributionFromEntry(base + query, ref, now);

describe("booking source attribution", () => {
  it("distinguishes paid Google, GBP, Google search, social, referral, paid social and direct", () => {
    assert.equal(classifyAttribution(entry("?gclid=sample_123", "https://google.com/search?q=private")), "google_ads");
    assert.equal(classifyAttribution(entry("?gbraid=sample_123")), "google_ads");
    assert.equal(classifyAttribution(entry("?wbraid=sample_123")), "google_ads");
    assert.equal(classifyAttribution(entry("?utm_source=google&utm_medium=cpc&utm_campaign=123")), "google_ads");
    assert.equal(classifyAttribution(entry("?utm_source=google&utm_medium=organic&utm_campaign=gbp_updates")), "google_business_profile");
    assert.equal(classifyAttribution(entry("", "https://maps.google.com/maps?q=dogs")), "google_business_profile");
    assert.equal(classifyAttribution(entry("", "https://www.google.com/search?q=dogs")), "google_search");
    assert.equal(classifyAttribution(entry("", "https://l.instagram.com/path")), "social");
    assert.equal(classifyAttribution(entry("?utm_source=instagram&utm_medium=paid_social")), "other_paid");
    assert.equal(classifyAttribution(entry("", "https://www.bing.com/search?q=dogs")), "organic_search");
    assert.equal(classifyAttribution(entry("", "https://example.org/ref?q=private")), "referral");
    assert.equal(classifyAttribution(entry("", "https://k9atelier.com/services")), "direct");
  });
  it("retains recent last external source across direct navigation, but expires stale data", () => {
    const paid = entry("?gclid=abc_123&utm_source=google&utm_medium=cpc&utm_campaign=12345");
    assert.deepEqual(chooseAttribution(entry(), paid), paid);
    assert.deepEqual(chooseAttribution(entry("", "https://instagram.com"), paid), entry("", "https://instagram.com"));
    assert.equal(parseBookingAttribution(paid, now + ATTRIBUTION_TTL_MS + 1), null);
    assert.equal(parseBookingAttribution({...paid, capturedAt: now + 10*60*1000}, now), null);
  });
  it("does not retain raw click identifiers, full URLs, unrelated query values or email labels", () => {
    const data = entry("?utm_source=google&utm_campaign=private%40example.com&gclid=sample_click_123&email=abc%40example.com", "https://example.org/path?secret=123");
    assert.equal(data.campaign, null);
    assert.equal(data.referrerHost, "example.org");
    assert.equal(data.clickIdKind, "gclid");
    assert.doesNotMatch(JSON.stringify(data), /sample_click_123|secret|abc@example.com|private@example.com/);
  });
  it("shows admin source, campaign, and new/returning status, without confusing historical or staff records", () => {
    assert.equal(adminAttributionLabel(null), "Not recorded");
    assert.equal(adminAttributionLabel(null, true), "Staff-created · source not recorded");
    assert.equal(adminAttributionLabel({channel:"google_ads",source:"google",medium:"cpc",campaign:"123456",customerKind:"first_recorded"}), "Google Ads · Campaign: 123456 · First recorded booking");
    assert.equal(adminAttributionLabel({channel:"google_ads",source:"google",medium:"cpc",campaign:"24180715154",content:"12345",customerKind:"returning"}), "Google Ads · Campaign: Mobile Grooming (24180715154) · Ad: 12345 · Returning customer");
  });
  it("wires both public booking submissions and only writes after the authenticated booking succeeds", () => {
    for (const route of ["src/app/api/appointments/route.ts","src/app/api/booking/group/route.ts"]) {
      const source = readFileSync(route, "utf8");
      assert.ok(source.indexOf('if ("error" in result)') < source.indexOf("await recordBookingAttribution"));
      assert.ok(source.indexOf("await recordBookingAttribution") < source.lastIndexOf("status: 201"));
    }
    for (const client of ["src/lib/appointments/client.ts","src/components/booking/BookingGroupConfirmStep.tsx"]) {
      const source = readFileSync(client, "utf8");
      assert.match(source, /bookingAttribution: captureBookingAttribution\(\)/);
      assert.match(source, /clearBookingAttribution\(\)/);
    }
    const server = readFileSync("src/lib/booking-attribution-server.ts", "utf8");
    assert.match(server, /ignoreDuplicates: true/);
    assert.match(server, /sec-gpc/);
    assert.match(server, /AbortSignal.timeout\(2500\)/);
    assert.match(server, /catch \{ console.warn/);
    const adminRoute = readFileSync("src/app/api/admin/appointments/route.ts", "utf8");
    assert.match(adminRoute, /if \("error" in day\)/);
    assert.match(adminRoute, /await attachAdminBookingAttribution\(day.appointments\)/);
    assert.match(readFileSync("src/components/admin/AdminCalendar.tsx", "utf8"), /Booking source:/);
  });
});

describe("booking attribution database", () => {
  it("enforces private access, one row per dog, group deduplication, and cascading deletion", async () => {
    const db = new PGlite();
    try {
      await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.appointments(id uuid primary key);");
      await db.exec(readFileSync("supabase/migrations/20270101120000_booking_attribution.sql", "utf8"));
      const first = "11111111-1111-4111-8111-111111111111", second = "22222222-2222-4222-8222-222222222222";
      await db.query("insert into appointments(id) values ($1),($2)", [first, second]);
      const row = "insert into booking_attribution(appointment_id,submission_id,channel,customer_kind,captured_at) values ($1,$2,'google_ads','first_recorded',now())";
      await db.exec("set role service_role");
      await db.query(row, [first, first]); await db.query(row, [second, first]);
      const counts = await db.query("select count(*)::int as dogs, count(distinct submission_id)::int as bookings from booking_attribution");
      assert.deepEqual(counts.rows, [{dogs:2, bookings:1}]);
      await assert.rejects(db.query(row, [first, first]), /duplicate key/);
      await db.exec("reset role; set role authenticated");
      await assert.rejects(db.query("select * from booking_attribution"), /permission denied/);
      await db.exec("reset role; set role anon");
      await assert.rejects(db.query("select * from booking_attribution"), /permission denied/);
      await db.exec("reset role");
      await db.query("delete from appointments where id=$1", [first]);
      assert.deepEqual((await db.query("select count(*)::int as remaining from booking_attribution")).rows,[{remaining:1}]);
    } finally { await db.close(); }
  });
});

describe("actual booking client source capture", () => {
  it("carries an external website visit into the booking POST, retains it on error, and clears it on success/opt-out", async () => {
    const { captureBookingAttribution, clearBookingAttribution } = await import("./booking-attribution-client");
    const { createCustomerAppointment } = await import("./appointments/client");
    const { ATTRIBUTION_STORAGE_KEY } = await import("./booking-attribution");
    const store = new Map<string, string>();
    const win = {
      location: { href: "https://k9atelier.com/?gclid=sample_click&utm_source=google&utm_medium=cpc&utm_campaign=24180715154", pathname:"/" },
      navigator: {globalPrivacyControl:false,doNotTrack:"0"},
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    };
    const oldWindow = Object.getOwnPropertyDescriptor(globalThis,"window");
    const oldDocument = Object.getOwnPropertyDescriptor(globalThis,"document");
    const originalFetch = globalThis.fetch;
    try {
      Object.defineProperty(globalThis,"window",{value:win,configurable:true});
      Object.defineProperty(globalThis,"document",{value:{referrer:"https://google.com/search?q=dogs"},configurable:true});
      assert.equal(captureBookingAttribution()?.campaign,"24180715154");
      win.location = { href:"https://k9atelier.com/book",pathname:"/book" };
      let posted: Record<string,unknown> = {};
      let fail = true;
      globalThis.fetch = async (_url, init) => {
        posted = JSON.parse(String(init?.body));
        return new Response(JSON.stringify(fail ? {error:"temporary"} : {appointment:{id:"reservation"}}),{status: fail ? 400 : 201});
      };
      await assert.rejects(createCustomerAppointment({petId:"example"}));
      assert.ok(store.has(ATTRIBUTION_STORAGE_KEY));
      assert.equal(classifyAttribution(parseBookingAttribution(posted.bookingAttribution)!),"google_ads");
      fail = false;
      await createCustomerAppointment({petId:"example"});
      assert.equal(store.has(ATTRIBUTION_STORAGE_KEY),false);
      win.navigator.globalPrivacyControl = true;
      assert.equal(captureBookingAttribution(),null);
      clearBookingAttribution();
    } finally {
      globalThis.fetch = originalFetch;
      if (oldWindow) Object.defineProperty(globalThis,"window",oldWindow); else Reflect.deleteProperty(globalThis,"window");
      if (oldDocument) Object.defineProperty(globalThis,"document",oldDocument); else Reflect.deleteProperty(globalThis,"document");
    }
  });
});
