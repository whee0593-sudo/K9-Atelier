import assert from "node:assert/strict";
import { test } from "node:test";
import { validateProfilePatchInput } from "./validation";

test("profile updates ignore birthday from older clients", () => {
  assert.deepEqual(validateProfilePatchInput({ birthday: "2000-02-29" }), {});
});
