import { test } from "node:test";
import assert from "node:assert/strict";
import { longestLine, pieces, readable } from "./readable";

test("readable : aucune ligne trop longue pour l'outil Read, rien de perdu", () => {
  const long = "mot ".repeat(2000).trim(); // 7 999 caractères
  const data = { ctx: { a: 1 }, items: Array.from({ length: 30 }, (_, i) => ({ id: i, title: `Titre ${i}`, content: long })) };
  const out = readable(data);
  assert.ok(longestLine(out) < 1700, `ligne de ${longestLine(out)} caractères`);
  const back = JSON.parse(out) as { items: { id: number; content: string[] }[] };
  assert.equal(back.items.length, 30);
  assert.equal(back.items[29].content.join(""), long);
});

test("pieces coupe sur une espace quand c'est possible", () => {
  const p = pieces("a ".repeat(1000), 100);
  assert.ok(p.every((x) => x.length <= 100));
  assert.equal(p.join(""), "a ".repeat(1000));
});
