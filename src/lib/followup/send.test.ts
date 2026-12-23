import assert from "node:assert/strict";
import { it } from "node:test";
import { setCommunicationLogStoreForTests } from "@/lib/communications/dispatch";
import { createMemoryCommunicationLogStore } from "@/lib/communications/memory-store";
import { sendNextDayFollowUp } from "@/lib/followup/send";

it("skips the entire next-day SMS while the customer is marked as reviewed", async (t) => {
  t.mock.property(process, "env", {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example",
    SUPABASE_SECRET_KEY: "test-secret",
    TWILIO_ACCOUNT_SID: "test-account",
    TWILIO_AUTH_TOKEN: "test-token",
    TWILIO_FROM_NUMBER: "+15615550101",
  });
  setCommunicationLogStoreForTests(createMemoryCommunicationLogStore());
  t.after(() => setCommunicationLogStoreForTests(null));

  const now = new Date("2026-12-23T15:00:00Z");
  const customerId = "11111111-1111-4111-8111-111111111111";
  const appointment = {
    id: "22222222-2222-4222-8222-222222222222",
    customer_id: customerId,
    pet_id: "33333333-3333-4333-8333-333333333333",
    service_id: "full-groom",
    service_name: "Full Groom",
    status: "confirmed",
    service_ended_at: "2026-12-22T19:00:00Z",
    profiles: { first_name: "Alex", phone: "+15615550102" },
    pets: { name: "Milo" },
  };
  let reviewed = true;
  let reviewLookupFails = false;
  const sentTexts: string[] = [];
  let sentMarks = 0;

  t.mock.method(globalThis, "fetch", async (input: URL | string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/customer_google_reviews") {
      assert.equal(url.searchParams.get("customer_id"), `eq.${customerId}`);
      if (reviewLookupFails) {
        return Response.json({ message: "Unavailable" }, { status: 500 });
      }
      return Response.json(reviewed ? [{ customer_id: customerId }] : []);
    }
    if (url.pathname === "/rest/v1/appointments") {
      if (init?.method === "PATCH") {
        sentMarks += 1;
        return new Response(null, { status: 204 });
      }
      return Response.json([appointment]);
    }
    if (url.pathname === "/rest/v1/customer_sms_messages") {
      return new Response(null, { status: 201 });
    }
    assert.equal(url.hostname, "api.twilio.com");
    sentTexts.push(new URLSearchParams(String(init?.body)).get("Body") ?? "");
    return Response.json({ sid: "test-message" }, { status: 201 });
  });

  assert.deepEqual(await sendNextDayFollowUp(now), { sent: 0, skipped: 1, failed: 0 });
  assert.deepEqual(sentTexts, []);
  assert.equal(sentMarks, 0);

  reviewLookupFails = true;
  assert.deepEqual(await sendNextDayFollowUp(now), { sent: 0, skipped: 0, failed: 1 });
  assert.deepEqual(sentTexts, []);
  assert.equal(sentMarks, 0);

  reviewLookupFails = false;
  reviewed = false;
  assert.deepEqual(await sendNextDayFollowUp(now), { sent: 1, skipped: 0, failed: 0 });
  assert.equal(sentTexts.length, 1);
  assert.match(sentTexts[0]!, /Google review:/);
  assert.equal(sentMarks, 1);
});
