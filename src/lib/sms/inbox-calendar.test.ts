import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesInboxSearch, smsDay, smsMonthDays } from "./inbox-calendar";
import type { StaffSmsInboxItem } from "./inbox-copy";

const historicalText: StaffSmsInboxItem = {
  id: "1", direction: "inbound", customerName: "José Rivera",
  petNames: "Bella", phone: "+12125550123", body: "Hello",
  mediaUrls: [], createdAt: "2026-08-24T02:00:00Z",
};

test("groups texts by the studio's local date across UTC midnight and DST", () => {
  assert.equal(smsDay(historicalText.createdAt), "2026-08-23");
  assert.equal(smsDay("2026-11-22T04:59:59Z"), "2026-11-21");
  assert.equal(smsDay("2026-11-22T05:00:00Z"), "2026-11-22");
  assert.deepEqual(smsMonthDays(2024, 1), { leading: 4, count: 29 });
});

test("matches partial historical names, dogs, formatted phone numbers and linked emails", () => {
  const recipient = {
    id: "2", firstName: "José", lastName: "Rivera", name: "José Rivera",
    email: "jrivera@example.com", phone: "+12125550124", petNames: ["Luna"], canText: true,
  };
  for (const query of ["JOS RIV", "bell", "(212) 555-01", "jrivera@exam", "lun"]) {
    assert.equal(matchesInboxSearch(historicalText, recipient, query), true, query);
  }
  assert.equal(matchesInboxSearch(historicalText, recipient, "unrelated"), false);
});

test("matches any partial keyword in incoming and outgoing message bodies", () => {
  const incoming = { ...historicalText, body: "Can we reschedule? 周五下午可以。" };
  const outgoing = { ...historicalText, direction: "outbound" as const, body: "We can arrive at 3:45." };

  assert.equal(matchesInboxSearch(incoming, undefined, "unrelated SCHED"), true);
  assert.equal(matchesInboxSearch(incoming, undefined, "周五"), true);
  assert.equal(matchesInboxSearch(outgoing, undefined, "45"), true);
  assert.equal(matchesInboxSearch(outgoing, undefined, "unrelated missing"), false);
});
