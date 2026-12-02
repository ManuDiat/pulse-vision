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

test("applyInBatches recoupe un lot qui dépasse le délai de la base", async () => {
  const pairs: Record<string, number | null> = {};
  for (let i = 1; i <= 50; i++) pairs[String(i)] = null;
  const sizes: number[] = [];
  const res = await applyInBatches(pairs, async (part) => {
    const n = Object.keys(part).length;
    sizes.push(n);
    if (n > 20) throw new Error("enregistrement : canceling statement due to statement timeout");
    return { merged: 0, none: n, refused: [] };
  });
  assert.deepEqual(sizes, [50, 25, 13, 12, 25, 13, 12]);
  assert.equal(res.none, 50);
});

test("applyInBatches ne masque pas les autres erreurs", async () => {
  await assert.rejects(applyInBatches({ "1": null, "2": null }, async () => { throw new Error("refusé"); }), /refusé/);
});
