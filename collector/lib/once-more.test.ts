import { test } from "node:test";
import assert from "node:assert/strict";
import { onceMoreOnTimeout, singleRetry } from "./db";

type Res = { data: number | null; error: { message: string; code?: string } | null };
const ok: Res = { data: 2, error: null };
const late: Res = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
const other: Res = { data: null, error: { code: "42501", message: "permission denied" } };

/** Rejoue les réponses données et compte les appels */
async function play(answers: Res[]) {
  let calls = 0;
  const res = await onceMoreOnTimeout(async () => answers[calls++], "essai", 0);
  return { res, calls };
}

test("réponse correcte : un seul appel", async () => assert.deepEqual(await play([ok]), { res: ok, calls: 1 }));
test("délai dépassé puis réponse : le second essai compte", async () => assert.deepEqual(await play([late, ok]), { res: ok, calls: 2 }));
test("deux délais dépassés : l'erreur est rendue, sans troisième appel", async () => assert.deepEqual(await play([late, late]), { res: late, calls: 2 }));
test("autre erreur : pas de nouvel essai", async () => assert.deepEqual(await play([other]), { res: other, calls: 1 }));

test("lecture en pages : un seul nouvel essai pour toute la lecture", async () => {
  const answers = [ok, late, ok, late, ok];
  let calls = 0;
  const read = singleRetry(0);
  const next = () => read(async () => answers[calls++], "essai");
  assert.deepEqual([await next(), await next(), await next()], [ok, ok, late]);
  assert.equal(calls, 4);
});
