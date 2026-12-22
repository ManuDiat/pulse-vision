import { test } from "node:test";
import assert from "node:assert/strict";
import { newestNeeds, semFrInBatches, SEM_FR_BATCH, toExamine, WAIT_MS } from "../ai/xlink";
import type { XRow } from "../ai/xlink-match";

const timeout = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const found = (lot: number[]) => ({ data: { [lot[0]]: [[900, 0.9]] }, error: null });
const quick = { pauseMs: 0 };

test("semFrInBatches demande les voisines par lots et les assemble", async () => {
  const sizes: number[] = [];
  const res = await semFrInBatches(ids(2 * SEM_FR_BATCH + 1), async (lot) => (sizes.push(lot.length), found(lot)), quick);
  assert.deepEqual(sizes, [SEM_FR_BATCH, SEM_FR_BATCH, 1]);
  assert.deepEqual(Object.keys(res.found), ["1", String(SEM_FR_BATCH + 1), String(2 * SEM_FR_BATCH + 1)]);
  assert.equal(res.failed.size, 0);
});

test("un lot en délai dépassé est redemandé une fois, après les autres", async () => {
  const order: number[] = [];
  const res = await semFrInBatches(ids(SEM_FR_BATCH + 1), async (lot) => (order.push(lot[0]), order.length === 1 ? timeout : found(lot)), quick);
  assert.deepEqual(order, [1, SEM_FR_BATCH + 1, 1]);
  assert.equal(res.failed.size, 0);
});

test("deux délais dépassés : posts en échec, sans troisième appel", async () => {
  let calls = 0;
  const res = await semFrInBatches([1, 2], async () => (calls++, timeout), quick);
  assert.equal(calls, 2);
  assert.deepEqual([...res.failed], [1, 2]);
});

test("une autre erreur n'est pas redemandée", async () => {
  let calls = 0;
  const res = await semFrInBatches([1], async () => (calls++, { data: null, error: { code: "28000", message: "jeton invalide" } }), quick);
  assert.equal(calls, 1);
  assert.deepEqual([...res.failed], [1]);
});

test("temps écoulé : les posts restants sont en échec, sans appel", async () => {
  let t = 0;
  let calls = 0;
  const res = await semFrInBatches(ids(3 * SEM_FR_BATCH), async (lot) => (calls++, (t += 60), found(lot)), { pauseMs: 0, budgetMs: 100, now: () => t });
  assert.equal(calls, 2);
  assert.equal(res.failed.size, SEM_FR_BATCH);
});

const now = Date.parse("2026-12-22T12:00:00Z");
const post = (id: number, ageMs: number, checked: string | null): XRow => [id, "t", "t", new Date(now - ageMs).toISOString(), checked];

test("les posts jamais examinés ou à empreinte récente passent d'abord", () => {
  assert.deepEqual(newestNeeds([post(1, 0, "x"), post(2, 0, null), post(3, 0, "x")], [3]), [2, 3, 1]);
});

test("un post sans réponse reste à examiner, sauf s'il attend depuis longtemps avec des candidates", () => {
  const xs = [post(1, 0, null), post(2, 0, null), post(3, WAIT_MS, null), post(4, WAIT_MS, null), post(5, 0, null)];
  const items = [1, 3].map((id) => ({ id, candidates: [{ id: 90 + id }] }));
  const r = toExamine(xs, items, new Set([1, 2, 3, 4]), now);
  assert.deepEqual(r.items.map((i) => i.id), [3]);
  assert.deepEqual(r.cands, { 3: [93], 5: [] });
  assert.equal(r.waiting, 3);
});
