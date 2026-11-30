// Tests sans base : npx tsx --test lib/events.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { collapseToEvents, planMerges, topOverlap, type CandidatePair } from "./events";

const pair = (a: number, b: number, decision: CandidatePair["decision"], similarity = 0.97, ev: [number | null, number | null] = [null, null]): CandidatePair => ({
  a,
  b,
  similarity,
  decision,
  reason: decision,
  event_a: ev[0],
  event_b: ev[1],
});

test("fusion simple et paire ambiguë laissée séparée", () => {
  const plan = planMerges([pair(1, 2, "fusion"), pair(2, 3, "ambigu")]);
  assert.deepEqual(plan.groups, [[1, 2]]);
  assert.deepEqual(plan.ambiguous.map((x) => [x.a, x.b]), [[2, 3]]);
});

test("jamais de contradiction par transitivité", () => {
  // 1 = 2 et 2 = 3, mais 1 contredit 3 : la paire la plus proche gagne, l'autre devient ambiguë
  const plan = planMerges([pair(1, 2, "fusion", 0.99), pair(2, 3, "fusion", 0.96), pair(1, 3, "contradiction")]);
  assert.deepEqual(plan.groups, [[1, 2]]);
  assert.equal(plan.blocked.length, 1);
  assert.deepEqual(plan.ambiguous.map((x) => [x.a, x.b, x.reason]), [[2, 3, "même fait, mais contradiction dans le groupe"]]);
});

test("événements existants : rien de nouveau, rien envoyé ; une news de plus, groupe envoyé", () => {
  assert.deepEqual(planMerges([pair(1, 2, "fusion", 0.97, [10, 10])]).groups, []);
  const plan = planMerges([pair(1, 2, "fusion", 0.97, [10, 10]), pair(2, 3, "fusion", 0.97, [10, 11])]);
  assert.deepEqual(plan.groups, [[1, 2, 3]]);
});

test("une contradiction avec une news déjà dans l'événement bloque la fusion", () => {
  // 1 et 2 sont déjà dans l'événement 10 ; 3 ressemble à 2 mais contredit 1
  const plan = planMerges([pair(1, 2, "distinct", 0.9, [10, 10]), pair(2, 3, "fusion", 0.97, [10, null]), pair(1, 3, "contradiction", 0.95, [10, null])]);
  assert.deepEqual(plan.groups, []);
});

test("classements : première occurrence d'un événement, recouvrement avec dénominateur", () => {
  const ev = new Map([
    [1, 100],
    [2, 100],
    [3, 101],
  ]);
  const old = collapseToEvents([2, 1, 3, 4], (id) => ev.get(id));
  assert.deepEqual(old, [100, 101, "news4"]);
  assert.deepEqual(topOverlap(old, [101, 100, 7], 2), { num: 2, den: 2 });
  assert.deepEqual(topOverlap(old, [7], 20), { num: 0, den: 3 });
});
