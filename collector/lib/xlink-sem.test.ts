import { test } from "node:test";
import assert from "node:assert/strict";
import { semFrInBatches, SEM_FR_BATCH } from "../ai/xlink";

const timeout = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("semFrInBatches demande les voisines par lots et les assemble", async () => {
  const sizes: number[] = [];
  const res = await semFrInBatches(ids(2 * SEM_FR_BATCH + 1), async (lot) => {
    sizes.push(lot.length);
    return { data: { [lot[0]]: [[900, 0.9]] }, error: null };
  });
  assert.deepEqual(sizes, [SEM_FR_BATCH, SEM_FR_BATCH, 1]);
  assert.deepEqual(Object.keys(res), ["1", String(SEM_FR_BATCH + 1), String(2 * SEM_FR_BATCH + 1)]);
});

test("un lot en délai dépassé est redemandé une seule fois, puis sauté", async () => {
  let calls = 0;
  const res = await semFrInBatches(ids(SEM_FR_BATCH + 1), async (lot) => {
    calls++;
    return lot[0] === 1 ? timeout : { data: { [lot[0]]: [[900, 0.9]] }, error: null };
  });
  assert.equal(calls, 3);
  assert.deepEqual(Object.keys(res), [String(SEM_FR_BATCH + 1)]);
});

test("une autre erreur n'est pas redemandée", async () => {
  let calls = 0;
  await semFrInBatches([1], async () => {
    calls++;
    return { data: null, error: { code: "28000", message: "jeton invalide" } };
  });
  assert.equal(calls, 1);
});
