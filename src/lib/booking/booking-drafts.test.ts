import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/booking/draft/route";

const origin = "https://k9atelier.com";
function draftRequest(body: string, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/booking/draft`, {
    method: "POST",
    headers: { origin: requestOrigin, "content-type": "application/json" },
    body,
  });
}

it("rejects cross-site requests, credential fields and oversized drafts", async () => {
  assert.equal((await POST(draftRequest("{}", "https://other.example"))).status, 403);
  for (const key of ["password", "signInPassword", "clientSecret", "cardNumber", "cvc"]) {
    assert.equal((await POST(draftRequest(JSON.stringify({ fields: { owner: { [key]: "test" } } })))).status, 400);
  }
  assert.equal((await POST(draftRequest(JSON.stringify({ fields: { owner: { firstName: "x".repeat(50000) } } })))).status, 413);
});

it("stores partial fields and rejects direct access and stale revisions", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid());`);
    const migration = readFileSync(new URL("../../../supabase/migrations/20261128210000_booking_drafts.sql", import.meta.url), "utf8");
    await db.exec(migration);
    const token = "a".repeat(64);
    const originHash = "b".repeat(64);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`SET ROLE ${role}`);
      await assert.rejects(db.exec("SELECT * FROM public.booking_drafts"), /permission denied/);
      await assert.rejects(db.query("SELECT public.open_booking_draft($1,$2,NULL)", [token, originHash]), /permission denied/);
      await db.exec("RESET ROLE");
    }
    await db.exec("SET ROLE service_role");
    assert.deepEqual((await db.query("SELECT public.open_booking_draft($1,$2,NULL) AS opened", [token, originHash])).rows, [{ opened: true }]);
    const patch = `UPDATE public.booking_drafts SET fields=$1::jsonb, revision=revision+1
      WHERE token_hash=$2 AND revision=$3 RETURNING fields,revision`;
    const fields = { dog: { name: "Test dog" }, address: { street: "Unfinished address" } };
    assert.deepEqual((await db.query(patch, [JSON.stringify(fields), token, 0])).rows, [{ fields, revision: 1 }]);
    assert.deepEqual((await db.query(patch, ["{}", token, 0])).rows, []);
    for (let index = 1; index < 30; index++) {
      await db.query("SELECT public.open_booking_draft($1,$2,NULL)", [index.toString(16).padStart(64, "0"), originHash]);
    }
    assert.deepEqual((await db.query("SELECT public.open_booking_draft($1,$2,NULL) AS opened", ["c".repeat(64), originHash])).rows, [{ opened: false }]);
  } finally {
    await db.close();
  }
});
