import { test } from "node:test";
import assert from "node:assert/strict";
import { readCapped } from "./http";

const MO = 1024 * 1024;
/** Réponse en flux, sans content-length : la limite se vérifie à la lecture */
const reponse = (taille: number) =>
  new Response(new ReadableStream({
    start(c) {
      for (let n = 0; n < taille; n += MO) c.enqueue(new Uint8Array(Math.min(MO, taille - n)).fill(97));
      c.close();
    },
  }));

test("limite commune : 5 Mo", async () => {
  assert.equal((await readCapped(reponse(5 * MO), "exemple.org")).length, 5 * MO);
  await assert.rejects(readCapped(reponse(7 * MO), "exemple.org"), /trop grosse \(> 5 Mo\)/);
});

test("metr.org : flux complet jusqu'à 15 Mo, pas au-delà", async () => {
  assert.equal((await readCapped(reponse(7 * MO), "metr.org")).length, 7 * MO);
  await assert.rejects(readCapped(reponse(16 * MO), "metr.org"), /trop grosse \(> 15 Mo\)/);
});

test("taille annoncée trop grande : refus sans lecture", async () => {
  await assert.rejects(readCapped(new Response("a", { headers: { "content-length": String(6 * MO) } }), "exemple.org"), /trop grosse/);
});
