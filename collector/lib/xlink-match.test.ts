// Tests sans base : npx tsx --test lib/xlink-match.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { trigrams, trigramSimilarity } from "./text";
import { matchPosts, type NewsRow, type XRow } from "../ai/xlink-match";

const sim = (a: string, b: string) => trigramSimilarity(trigrams(a), trigrams(b));

test("trigrammes : mêmes valeurs que similarity() de pg_trgm (relevées en base le 01/12)", () => {
  const cases: [string, string, number][] = [
    ["Une page web présentée comme créée par Claude Opus 5.6, en test restreint", "Anthropic testerait Claude Opus 5.6 en A/B", 0.270588],
    [
      "The Information : Nvidia exige la liste des clients finaux des néoclouds pour leur vendre des GPU",
      "Nvidia exige des neoclouds la liste de leurs clients avant d'allouer ses puces, selon The Information",
      0.522124,
    ],
    ["L'action Anthropic prend 11 % et repasse au-dessus de 100 dollars", "Les valeurs tech portent Wall Street, l'action Anthropic dépasse 100 dollars", 0.382979],
  ];
  for (const [a, b, s] of cases) assert.equal(sim(a, b).toFixed(6), s.toFixed(6));
  assert.equal(sim("", "abc"), 0);
});

// Corpus de fond : des news sans rapport, pour que les mots courants pèsent peu
const filler: NewsRow[] = Array.from({ length: 40 }, (_, i) => [
  1000 + i,
  `Generic AI story number ${i} about agents and models`,
  `Une news IA générique numéro ${i} sur les agents et les modèles`,
  "2026-11-30T10:00:00Z",
  1,
  "2026-11-30T11:00:00Z",
]);

test("la news au titre français le plus proche est ajoutée, même si la règle de mots la rate", () => {
  const news: NewsRow[] = [
    ...filler,
    [1, "SpaceXSI absorbs Cursor into Grok Build", "SpaceXSI fond Cursor dans Grok Build et abandonne la marque", "2026-11-30T18:00:00Z", 3, "2026-11-30T19:00:00Z"],
  ];
  const post: XRow = [9, "@SpaceXSI : Coding at SpaceX is united", "SpaceXSI unifie le code sous Grok Build : l'appli Cursor devient Grok Build Desktop", "2026-11-30T23:00:00Z", null];
  const items = matchPosts([post], news);
  assert.deepEqual(items.map((i) => i.candidates.map((c) => c.id)), [[1]]);
});

test("une candidate des mots aux titres français sans rapport est retirée", () => {
  const news: NewsRow[] = [
    ...filler,
    [2, "Zeta Quorx launches Plimbo", "Lancement réussi chez Zeta", "2026-11-30T18:00:00Z", 2, "2026-11-30T19:00:00Z"],
  ];
  // Mêmes mots rares dans le titre brut (Zeta, Quorx, Plimbo), titre français sans rapport
  const post: XRow = [9, "@x : Zeta Quorx Plimbo", "Un humoriste raille une marque de céréales", "2026-11-30T20:00:00Z", null];
  assert.equal(matchPosts([post], news).length, 0);
  // Avec un titre français proche, la candidate reste
  const close: XRow = [9, "@x : Zeta Quorx Plimbo", "Zeta lance Plimbo, son nouveau produit Quorx", "2026-11-30T20:00:00Z", null];
  assert.deepEqual(matchPosts([close], news)[0]?.candidates.map((c) => c.id), [2]);
});

test("la news au titre proche déjà examinée n'est pas reproposée", () => {
  const news: NewsRow[] = [
    ...filler,
    [1, "SpaceXSI absorbs Cursor into Grok Build", "SpaceXSI fond Cursor dans Grok Build et abandonne la marque", "2026-11-30T18:00:00Z", 3, "2026-11-30T19:00:00Z"],
  ];
  const post: XRow = [9, "@SpaceXSI : Coding at SpaceX is united", "SpaceXSI unifie le code sous Grok Build : l'appli Cursor devient Grok Build Desktop", "2026-11-30T23:00:00Z", "2026-12-01T00:00:00Z"];
  assert.equal(matchPosts([post], news).length, 0);
});
