// Tests sans base ni modèle : npx tsx --test lib/empreintes-fr.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { auc, equivalentThreshold, frenchText, rankOf, recallAtFpr, sourceText } from "../embed/mesure-lib";

test("textes : même forme que _embedding_text (0045 et 0065)", () => {
  assert.equal(sourceText({ title: "Titre", title_full: null }, "Extrait"), "Titre — Extrait");
  assert.equal(sourceText({ title: "Titre", title_full: "Titre complet" }, null), "Titre complet");
  assert.equal(sourceText({ title: "T", title_full: "" }, "x".repeat(900)).length, 4 + 400);
  assert.equal(frenchText({ title_fr: "  ", summary_fr: "r" }), null);
  assert.equal(frenchText({ title_fr: " Titre FR ", summary_fr: "Résumé" }), "Titre FR — Résumé");
  assert.equal(frenchText({ title_fr: "y".repeat(700), summary_fr: null })!.length, 600);
});

test("AUC et rappel à taux de faux positifs fixé", () => {
  assert.equal(auc([0.9, 0.95], [0.1, 0.2]), 1);
  assert.equal(auc([0.5], [0.5]), 0.5);
  assert.equal(auc([], [0.1]), null);
  const r = recallAtFpr([0.9, 0.8, 0.3], [0.1, 0.2, 0.85, 0.4, 0.5, 0.6, 0.15, 0.25, 0.35, 0.45], 0.1);
  assert.deepEqual(r, { threshold: 0.6, recall: 2 / 3 });
});

test("seuil équivalent : même part de paires au-dessus", () => {
  const before = [0.8, 0.85, 0.9, 0.94, 0.96];
  const after = [0.88, 0.9, 0.93, 0.955, 0.97];
  // 2 sur 5 au-dessus de 0,93 avant : la 2e plus haute après
  assert.equal(equivalentThreshold(before, after, 0.93), 0.955);
  assert.equal(equivalentThreshold(before, after, 0.99), 0.97);
});

test("rang de la jumelle", () => {
  const v = [[1, 0], [0.8, 0.6], [0.6, 0.8], [0, 1]];
  assert.equal(rankOf(v, 0, 1), 1);
  assert.equal(rankOf(v, 0, 2), 2);
  assert.equal(rankOf(v, 0, 3), 3);
});
