import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { POLICY_SURCHARGE_TERMS, POLICY_SURCHARGE_TERMS_VERSION } from "../charges/policy-surcharge-terms";

it("stores only explicit card-specific agreements, restricts access, and freezes each disclosed payment once", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create table public.profiles(id uuid primary key); create table public.policy_fee_claims(id uuid primary key);");
    await db.exec(readFileSync("supabase/migrations/20261222173020_policy_card_surcharge_authorizations.sql", "utf8"));
    const perms = await db.query<{ relrowsecurity: boolean; customer_select: boolean; public_select: boolean; service_insert: boolean }>("select relrowsecurity,has_table_privilege('authenticated',oid,'SELECT') customer_select,has_table_privilege('anon',oid,'SELECT') public_select,has_table_privilege('service_role',oid,'INSERT') service_insert from pg_class where relname in ('policy_card_surcharge_consents','policy_fee_surcharge_disclosures')");
    assert.equal(perms.rows.length, 2);
    for (const row of perms.rows) assert.deepEqual(row, { relrowsecurity: true, customer_select: false, public_select: false, service_insert: true });
    const user = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
    const card = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
    const claim = "cccccccc-cccc-4ccc-cccc-cccccccccccc";
    await db.query("insert into profiles values ($1)", [user]);
    await db.query("insert into policy_fee_claims values ($1)", [claim]);
    assert.equal(Number((await db.query<{ count: string }>("select count(*) from policy_card_surcharge_consents")).rows[0].count), 0);
    const accepted = await db.query<{ id: string }>("insert into policy_card_surcharge_consents(customer_id,payment_method_id,stripe_payment_method_id,card_brand,policy_version,terms_text,max_basis_points) values ($1,$2,'pm_test','visa',$3,$4,300) returning id", [user,card,POLICY_SURCHARGE_TERMS_VERSION,POLICY_SURCHARGE_TERMS]);
    const insert = "insert into policy_fee_surcharge_disclosures(stripe_idempotency_key,claim_id,customer_id,consent_id,payment_method_id,stripe_payment_method_id,principal_cents,surcharge_cents,actor_id,disclosure_channel) values ($1,$2,$3,$4,$5,'pm_test',15000,$6,$3,'staff_confirmed_notice')";
    const args = ["attempt-1",claim,user,accepted.rows[0].id,card,450];
    await db.query(insert,args);
    await assert.rejects(() => db.query(insert,args));
    await assert.rejects(() => db.query(insert,["attempt-2",claim,user,accepted.rows[0].id,card,451]));
    await db.query("update policy_card_surcharge_consents set revoked_at=now() where id=$1", [accepted.rows[0].id]);
    assert.equal(Number((await db.query<{ count: string }>("select count(*) from policy_card_surcharge_consents where revoked_at is null")).rows[0].count), 0);
    assert.equal(Number((await db.query<{ count: string }>("select count(*) from policy_fee_surcharge_disclosures")).rows[0].count),1);
  } finally { await db.close(); }
});
