import { test } from "node:test";
import assert from "node:assert/strict";
import { semInBatches, SEM_BATCH } from "../ai/regroup";
import { pairsToCheck, type RegroupRow } from "../ai/regroup-match";

const ok = (ids: number[], extra: Partial<{ sem: object; sem_fr: object; done: number[] }> = {}) => ({
  sem: { [ids[0]]: [999] },
  sem_fr: { [ids[1]]: [[998, 0.9]] },
  done: ids,
  ...extra,
});
const timeout = () => {
  throw new Error("voisines par le sens : canceling statement due to statement timeout");
};

test("semInBatches demande les voisines par lots et les assemble", async () => {
  const todo = Array.from({ length: 120 }, (_, i) => i + 1);
  const sizes: number[] = [];
  const res = await semInBatches(todo, [], async (ids) => {
    sizes.push(ids.length);
    return ok(ids);
  });
  assert.deepEqual(sizes, [SEM_BATCH, SEM_BATCH, 120 - 2 * SEM_BATCH]);
  assert.deepEqual(Object.keys(res.sem).map(Number), [1, 51, 101]);
  assert.deepEqual(res.sem["1"], [999]);
  assert.deepEqual(Object.keys(res.semFr).map(Number), [2, 52, 102]);
  assert.deepEqual(res.skipped, []);
  assert.equal(res.failedRecheck.size, 0);
});

test("semInBatches : un lot en délai dépassé est gardé pour le passage suivant", async () => {
  const todo = Array.from({ length: 2 * SEM_BATCH }, (_, i) => i + 1);
  let n = 0;
  const res = await semInBatches(todo, [SEM_BATCH + 3, 4], async (ids) => (n++ === 1 ? timeout() : ok(ids)));
  assert.deepEqual(Object.keys(res.sem).map(Number), [1]);
  assert.equal(res.skipped.length, SEM_BATCH - 1);
  assert.ok(!res.skipped.includes(SEM_BATCH + 3));
  assert.deepEqual([...res.failedRecheck], [SEM_BATCH + 3]);
});

test("semInBatches : un id absent de done n'est pas cru examiné", async () => {
  const res = await semInBatches([1, 2, 3], [3], async () => ok([1, 2, 3], { done: [1], sem: { 1: [5], 2: [6] } }));
  assert.deepEqual(res.sem, { "1": [5] });
  assert.deepEqual(res.skipped, [2]);
  assert.deepEqual([...res.failedRecheck], [3]);
});

test("semInBatches : une erreur durable ou une réponse mal formée arrête l'étape", async () => {
  await assert.rejects(semInBatches([1], [], async () => {
    throw new Error("voisines par le sens : permission denied for function regroup_sem");
  }));
  await assert.rejects(semInBatches([1], [], async () => ({ sem: {}, done: [1] })), /mal formée/);
});

test("une news gardée par un lot en échec n'est pas marquée examinée", async () => {
  const at = new Date().toISOString();
  const rows: RegroupRow[] = [
    [1, "OpenAI lance un modèle", "OpenAI lance un modèle", "résumé", at, null, 2],
    [2, "Autre sujet sans lien", "Autre sujet sans lien", "texte", at, null, 1],
  ] as unknown as RegroupRow[];
  const { skipped } = await semInBatches([1, 2], [], async () => timeout());
  const { deferred } = pairsToCheck(rows, {}, skipped, {}, []);
  assert.ok(deferred.has(1) && deferred.has(2));
});

test("semInBatches : une liste de voisines nulle est refusée", async () => {
  await assert.rejects(semInBatches([1], [], async () => ({ sem: { 1: null }, sem_fr: {}, done: [1] })), /mal formée/);
});
