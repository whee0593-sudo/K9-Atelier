import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogChargeGroups } from "./catalog";
import { catalogLinePatch } from "./list-amount";

test("checkout offers one combined flea and tick charge regardless of weight", () => {
  for (const weight of [null, 30]) {
    const group = catalogChargeGroups(weight).find(g => g.id === "add-on-care");
    const items = group?.items.filter(item => item.id === "flea-tick-fee") ?? [];
    assert.equal(items.length, 1);
    assert.equal(catalogLinePatch(items[0]).amount, 40);
  }
});
