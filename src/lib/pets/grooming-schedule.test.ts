import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { isGroomingSchedule } from "./grooming-schedule";
import { validateUpdatePetInput } from "./validation";

const first = { frequency: 2, weekdays: ["Monday", "Friday"], time: "morning" };
const second = { frequency: 6, weekdays: ["any"], time: "either" };
const custom = { ...first, frequency: "other", customFrequency: "Every 3–5 weeks" };
const invalidCustom = [
  { ...custom, customFrequency: " \t\n\u00a0" },
  { ...custom, customFrequency: undefined },
  { ...custom, customFrequency: 8 },
  { ...first, customFrequency: custom.customFrequency },
];

test("validates full schedules and exclusive weekday choices", () => {
  for (const value of [first, second, custom]) {
    assert.equal(isGroomingSchedule(value), true);
    assert.deepEqual(validateUpdatePetInput({ groomingSchedule: value }), { groomingSchedule: value });
  }
  for (const value of [
    ...invalidCustom,
    { ...first, frequency: 3 }, { ...first, time: null }, { ...first, weekdays: [] },
    { ...first, weekdays: ["Monday", "Monday"] }, { ...first, weekdays: ["Saturday"] },
    { ...second, weekdays: ["any", "Friday"] }, {},
  ]) {
    assert.equal(isGroomingSchedule(value), false);
    assert.throws(() => validateUpdatePetInput({ groomingSchedule: value }));
  }
  assert.deepEqual(validateUpdatePetInput({ name: "Coco" }), { name: "Coco" });
});

test("migration preserves legacy records and enforces independent schedules", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE authenticated;
      CREATE TABLE pets (id integer primary key, customer_id integer, grooming_preferences text);
      INSERT INTO pets VALUES (1, 42, 'Keep coat long'), (2, 42, NULL), (3, 56, NULL);
      ALTER TABLE pets ENABLE ROW LEVEL SECURITY;
      GRANT SELECT (id, customer_id) ON pets TO authenticated;
      CREATE POLICY pets_own ON pets FOR ALL TO authenticated
        USING (customer_id = 42) WITH CHECK (customer_id = 42);
    `);
    await db.exec(await readFile("supabase/migrations/20261202040447_pet_grooming_schedule.sql", "utf8"));
    assert.deepEqual((await db.query("SELECT grooming_preferences, grooming_schedule FROM pets WHERE id = 1")).rows,
      [{ grooming_preferences: "Keep coat long", grooming_schedule: null }]);
    await db.query("UPDATE pets SET grooming_schedule = $1 WHERE id = 2", [JSON.stringify(second)]);
    await db.exec(await readFile("supabase/migrations/20261202213529_pet_custom_grooming_frequency.sql", "utf8"));
    assert.deepEqual((await db.query("SELECT grooming_schedule FROM pets WHERE id = 2")).rows,
      [{ grooming_schedule: second }]);
    await db.exec("SET ROLE authenticated");
    for (const [id, value] of [[1, custom], [2, second], [3, custom]]) {
      const result = await db.query("UPDATE pets SET grooming_schedule = $1 WHERE id = $2", [JSON.stringify(value), id]);
      assert.equal(result.affectedRows, id === 3 ? 0 : 1);
    }
    await assert.rejects(db.query("UPDATE pets SET grooming_schedule = $1 WHERE id = 1",
      [JSON.stringify({ ...first, weekdays: ["any", "Monday"] })]));
    await assert.rejects(db.query("UPDATE pets SET grooming_schedule = $1 WHERE id = 1",
      [JSON.stringify({ ...first, weekdays: ["Friday", "Friday"] })]));
    for (const value of invalidCustom) {
      await assert.rejects(db.query("UPDATE pets SET grooming_schedule = $1 WHERE id = 1",
        [JSON.stringify(value)]));
    }
    assert.deepEqual((await db.query("SELECT grooming_schedule FROM pets ORDER BY id")).rows,
      [{ grooming_schedule: custom }, { grooming_schedule: second }]);
    await db.query("UPDATE pets SET grooming_schedule = $1 WHERE id = 1", [JSON.stringify(first)]);
    assert.deepEqual((await db.query("SELECT grooming_schedule FROM pets WHERE id = 1")).rows,
      [{ grooming_schedule: first }]);
  } finally {
    await db.close();
  }
});
