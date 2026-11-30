// Tests sans base : npx tsx --test lib/events.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { collapseToEvents, topOverlap } from "./events";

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
