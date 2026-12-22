import { test } from "node:test";
import assert from "node:assert/strict";
import { checkResults } from "../ai/questions";
import { shorten } from "./shorten";

const pending = [1, 2].map((id) => ({ id, version: `v${id}`, question: "?", news: [{ id: id * 10 }, { id: id * 10 + 1 }] }));
const none = (id: number) => ({ id, judged: [id * 10, id * 10 + 1], hits: [], status: null, summary: null, open: null });
const hit = (id: number, summary: string) => ({ id, judged: [id * 10 + 1], hits: [{ id: id * 10, apport: "Une date est annoncée." }], status: "partielle", summary, open: null });

test("un résumé trop long est coupé à la phrase, rien n'est refusé", () => {
  const phrase = "Une phrase de cinquante caractères, à peu près ici. ";
  const { items, errors } = checkResults([hit(1, phrase.repeat(9)), none(2)], pending);
  assert.deepEqual(errors, []);
  assert.equal(items.length, 2);
  const s = items[0].summary as string;
  assert.ok(s.length <= 400 && s.length > 300 && s.endsWith("ici."));
});

test("une question mal formée n'emporte pas l'autre, et sa raison est donnée", () => {
  const { items, errors } = checkResults([{ ...none(1), judged: [10] }, none(2)], pending);
  assert.deepEqual(items.map((i) => i.id), [2]);
  assert.deepEqual(errors, ["question 1 : 1 news ni lues ni retenues (les mettre dans judged)"]);
});

test("question absente, inconnue ou en double : signalée", () => {
  const { items, errors } = checkResults([none(1), none(1), none(9)], pending);
  assert.equal(items.length, 1);
  assert.equal(errors.length, 3);
});

test("shorten : texte court inchangé, coupe au mot sans fin de phrase, jamais au-delà du maximum", () => {
  assert.equal(shorten(" ok ", 10), "ok");
  assert.equal(shorten("mot ".repeat(50), 21), "mot mot mot mot mot…");
  assert.ok(shorten("x".repeat(500), 400).length <= 400);
  assert.equal(shorten("Version 5.6 prévue. Puis la suite arrive", 25), "Version 5.6 prévue.");
  assert.equal(shorten("a\uD800b\u{1F600}\0c", 10), "ab\u{1F600}c");
  // Un emoji à cheval sur la limite est retiré en entier
  assert.equal(shorten("x".repeat(8) + "\u{1F600}".repeat(5), 10), `${"x".repeat(8)}…`);
});

test("un id illisible est signalé sans arrêter les autres questions", () => {
  const { items, errors } = checkResults([{ ...none(1), id: { toString: null } }, none(1), none(2)], pending);
  assert.equal(items.length, 2);
  assert.equal(errors.length, 1);
});
