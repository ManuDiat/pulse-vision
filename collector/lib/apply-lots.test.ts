import { test } from "node:test";
import assert from "node:assert/strict";
import { applyInBatches } from "../ai/apply-lots";

test("applyInBatches envoie par lots et additionne les bilans", async () => {
  const pairs: Record<string, number | null> = {};
  for (let i = 1; i <= 120; i++) pairs[String(i)] = i % 2 ? null : i + 1000;
  const sizes: number[] = [];
  const res = await applyInBatches(pairs, async (part) => {
    sizes.push(Object.keys(part).length);
    const v = Object.values(part);
    return { merged: v.filter((x) => x !== null).length, none: v.filter((x) => x === null).length, refused: [{ raison: "x" }] };
  });
  assert.deepEqual(sizes, [50, 50, 20]);
  assert.equal(res.merged, 60);
  assert.equal(res.none, 60);
  assert.equal(res.refused.length, 3);
});
