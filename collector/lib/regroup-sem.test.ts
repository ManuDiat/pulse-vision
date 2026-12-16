import { test } from "node:test";
import assert from "node:assert/strict";
import { semInBatches, SEM_BATCH } from "../ai/regroup";

test("semInBatches demande les voisines par lots et les assemble", async () => {
  const todo = Array.from({ length: 120 }, (_, i) => i + 1);
  const sizes: number[] = [];
  const res = await semInBatches(todo, [], "t", {}, async (ids) => {
    sizes.push(ids.length);
    return { sem: { [ids[0]]: [999] }, sem_fr: { [ids[1]]: [[998, 0.9]] } };
  });
  assert.deepEqual(sizes, [SEM_BATCH, SEM_BATCH, 120 - 2 * SEM_BATCH]);
  assert.deepEqual(Object.keys(res.sem).map(Number), [1, 51, 101]);
  assert.deepEqual(Object.keys(res.semFr).map(Number), [2, 52, 102]);
  assert.deepEqual(res.skipped, []);
});

test("semInBatches : un lot en échec garde ses news pour le passage suivant", async () => {
  const todo = Array.from({ length: 2 * SEM_BATCH }, (_, i) => i + 1);
  let n = 0;
  const res = await semInBatches(todo, [SEM_BATCH + 3, 4], "t", {}, async (ids) => {
    if (n++ === 1) throw new Error("canceling statement due to statement timeout");
    return { sem: { [ids[0]]: [999] }, sem_fr: {} };
  });
  assert.deepEqual(Object.keys(res.sem).map(Number), [1]);
  assert.equal(res.skipped.length, SEM_BATCH - 1);
  assert.ok(!res.skipped.includes(SEM_BATCH + 3));
  assert.deepEqual([...res.failedRecheck], [SEM_BATCH + 3]);
});

test("semInBatches sans 'todo' (ancienne base) garde les voisines de regroup_recent", async () => {
  const res = await semInBatches(undefined, [], "t", { sem: { "5": [6] } }, async () => {
    throw new Error("ne doit pas être appelé");
  });
  assert.deepEqual(res.sem, { "5": [6] });
});
