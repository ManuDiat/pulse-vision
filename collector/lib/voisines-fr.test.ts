// Tests sans base : npx tsx --test lib/voisines-fr.test.ts (dans collector)
// Voisines françaises par rang (migration 0066) ajoutées aux candidates de xlink et de regroup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { symmetricNeighbours, withFrenchNeighbours } from "../ai/voisines-fr";
import { matchPosts, type NewsRow, type XRow } from "../ai/xlink-match";
import { pairsToCheck, type RegroupRow } from "../ai/regroup-match";

test("fusion : les voisines s'ajoutent après les candidates, sans doublon, 3 au plus, les plus proches d'abord", () => {
  const ok = () => true;
  assert.deepEqual(withFrenchNeighbours([1, 2, 3, 4, 5], [[6, 0.9], [2, 0.95], [7, 0.93], [8, 0.89], [9, 0.881]], ok), [1, 2, 3, 4, 5, 7, 6, 8]);
  // Les candidates existantes ne sont jamais évincées ni réordonnées
  assert.deepEqual(withFrenchNeighbours([5, 4], [[1, 0.9]], ok), [5, 4, 1]);
  // Sans candidate auparavant : les voisines seules
  assert.deepEqual(withFrenchNeighbours([], [[1, 0.9]], ok), [1]);
  // Voisines non admissibles écartées, la suivante prend la place
  assert.deepEqual(withFrenchNeighbours([], [[1, 0.95], [2, 0.94], [3, 0.93], [4, 0.92]], (id) => id !== 2), [1, 3, 4]);
  // Plafond réglable (FR_NEIGHBOURS=0 coupe l'ajout)
  assert.deepEqual(withFrenchNeighbours([1], [[2, 0.9]], ok, 0), [1]);
  assert.deepEqual(withFrenchNeighbours([1], undefined, ok), [1]);
});

test("voisinage symétrique : B voit A si A voit B, avec la meilleure similarité", () => {
  const m = symmetricNeighbours({ "1": [[2, 0.9], [3, 0.89]], "2": [[1, 0.91]] });
  assert.deepEqual(m.get(1), [[2, 0.91], [3, 0.89]]);
  assert.deepEqual(m.get(2), [[1, 0.91]]);
  assert.deepEqual(m.get(3), [[1, 0.89]]);
});

// ---------- Rattachement des posts X ----------
const filler: NewsRow[] = Array.from({ length: 40 }, (_, i) => [
  1000 + i,
  `Generic AI story number ${i} about agents and models`,
  `Une news IA générique numéro ${i} sur les agents et les modèles`,
  "2026-11-30T10:00:00Z",
  1,
  "2026-11-30T11:00:00Z",
]);

test("xlink : un post sans candidate par les mots est envoyé pour ses voisines françaises admissibles", () => {
  const news: NewsRow[] = [
    ...filler,
    [1, "Amazon unveils office suite", "Amazon dévoile une suite bureautique", "2026-11-30T18:00:00Z", 4, "2026-11-30T19:00:00Z"],
    // Hors fenêtre : 4 jours avant le post
    [2, "Old story", "Une vieille histoire", "2026-11-26T18:00:00Z", 2, "2026-11-26T19:00:00Z"],
    // Notée avant le dernier examen du post : déjà vue
    [3, "Seen story", "Une histoire déjà vue", "2026-11-30T12:00:00Z", 2, "2026-11-30T12:30:00Z"],
  ];
  const post: XRow = [9, "@aws : 亚马逊办公套件", "Un nouveau produit pour les bureaux", "2026-11-30T23:00:00Z", "2026-11-30T15:00:00Z"];
  assert.equal(matchPosts([post], news).length, 0, "aucune candidate par les mots");
  const semFr = { "9": [[1, 0.91], [2, 0.93], [3, 0.92], [77, 0.95]] as [number, number][] };
  const items = matchPosts([post], news, semFr);
  // 2 hors fenêtre, 3 déjà examinée, 77 absente des news notées
  assert.deepEqual(items.map((i) => i.candidates.map((c) => c.id)), [[1]]);
  // Même format pour l'IA qu'une candidate des mots
  assert.deepEqual(Object.keys(items[0].candidates[0]).sort(), ["id", "source_count", "title", "title_fr"]);
});

test("xlink : les voisines françaises s'ajoutent aux candidates des mots sans doublon", () => {
  const news: NewsRow[] = [
    ...filler,
    [1, "SpaceXSI absorbs Cursor into Grok Build", "SpaceXSI fond Cursor dans Grok Build et abandonne la marque", "2026-11-30T18:00:00Z", 3, "2026-11-30T19:00:00Z"],
    [4, "Other", "Une autre news proche", "2026-11-30T20:00:00Z", 1, "2026-11-30T21:00:00Z"],
  ];
  const post: XRow = [9, "@SpaceXSI : Coding at SpaceX is united", "SpaceXSI unifie le code sous Grok Build : l'appli Cursor devient Grok Build Desktop", "2026-11-30T23:00:00Z", null];
  const items = matchPosts([post], news, { "9": [[1, 0.93], [4, 0.9]] });
  assert.deepEqual(items.map((i) => i.candidates.map((c) => c.id)), [[1, 4]]);
});

// ---------- Regroupement ----------
const at = "2026-11-30T12:00:00Z";
const row = (id: number, title: string, titleFr: string, summary: string, checked: string | null = at): RegroupRow => [id, title, titleFr, summary, at, checked, 3];
function corpus(): RegroupRow[] {
  const rows: RegroupRow[] = [];
  for (let i = 0; i < 200; i++) rows.push(row(10000 + i, `Sujet ${i}`, `Brève numéro ${i} : mot${i}a mot${i}b`, `Résumé mot${i}c mot${i}d mot${i}e`));
  return rows;
}

test("regroup : une news sans doublon par les mots est envoyée pour ses voisines françaises", () => {
  const rows = corpus();
  rows.push(
    row(3001, "Amazon office", "Amazon lance une suite bureautique", "Résumé alpha"),
    row(3002, "亚马逊办公套件", "Le géant du commerce en ligne présente des outils de bureau", "Résumé bêta", null),
  );
  assert.equal(pairsToCheck(rows).items.find((i) => i.id === 3002), undefined, "rien par les mots");
  const it = pairsToCheck(rows, {}, [], { "3002": [[3001, 0.9]] }).items.find((i) => i.id === 3002);
  assert.deepEqual(it?.candidates.map((c) => c.id), [3001]);
});

test("regroup : 5 places pour le sens et les mots, puis 3 voisines françaises en plus (8 au plus)", () => {
  const rows = corpus();
  // 6 news qui partagent les mots rares de la news examinée : 5 gardées par les mots
  for (let k = 0; k < 6; k++) rows.push(row(4000 + k, `Quorx ${k}`, `Quorx Plimbo Zeta lance ${k}`, "Quorx Plimbo Zeta"));
  rows.push(row(4100, "Quorx", "Quorx Plimbo Zeta lance", "Quorx Plimbo Zeta", null));
  for (let k = 0; k < 4; k++) rows.push(row(4200 + k, `Autre ${k}`, `Autre sujet ${k}`, "rien"));
  const base = pairsToCheck(rows).items.find((i) => i.id === 4100)!.candidates.map((c) => c.id);
  assert.equal(base.length, 5);
  const semFr = { "4100": [[4200, 0.9], [base[0], 0.95], [4201, 0.89], [4202, 0.885], [4203, 0.881]] as [number, number][] };
  const got = pairsToCheck(rows, {}, [], semFr).items.find((i) => i.id === 4100)!.candidates.map((c) => c.id);
  assert.deepEqual(got, [...base, 4200, 4201, 4202]);
});

test("regroup : voisinage symétrique, la news récente propose l'ancienne qui l'a vue ; jamais l'inverse", () => {
  const rows = corpus();
  rows.push(row(5001, "A", "Premier récit sans mot commun", "x1", null), row(5002, "B", "Second récit différent", "x2", null));
  // La base a trouvé 5002 depuis 5001 : entre deux news jamais examinées, seule la plus récente (5002) propose
  const items = pairsToCheck(rows, {}, [], { "5001": [[5002, 0.92]] }).items;
  assert.deepEqual(items.find((i) => i.id === 5002)?.candidates.map((c) => c.id), [5001]);
  assert.equal(items.find((i) => i.id === 5001), undefined);
});

test("xlink : empreinte française arrivée après l'examen, les voisines notées avant redeviennent admissibles", () => {
  const news: NewsRow[] = [...filler, [3, "Seen story", "Une histoire déjà vue", "2026-11-30T12:00:00Z", 2, "2026-11-30T12:30:00Z"]];
  const post: XRow = [9, "@aws : 亚马逊办公套件", "Un nouveau produit pour les bureaux", "2026-11-30T23:00:00Z", "2026-11-30T15:00:00Z"];
  const semFr = { "9": [[3, 0.92]] as [number, number][] };
  assert.equal(matchPosts([post], news, semFr).length, 0, "notée avant l'examen : écartée");
  assert.deepEqual(matchPosts([post], news, semFr, [9]).map((i) => i.candidates.map((c) => c.id)), [[3]]);
});

test("regroup : relecture d'une news examinée par ses seules voisines françaises, une fois", () => {
  const rows = corpus();
  rows.push(
    row(6001, "Amazon office", "Amazon lance une suite bureautique", "Résumé alpha"),
    row(6002, "亚马逊办公套件", "Le géant du commerce en ligne présente des outils de bureau", "Résumé bêta"),
    row(6003, "Third", "Troisième récit", "Résumé gamma"),
  );
  // 6002 déjà examinée, son empreinte française est arrivée depuis ; 6001 et 6003 sont ses voisines
  const r = pairsToCheck(rows, {}, [], { "6002": [[6001, 0.9], [6003, 0.89]] }, [6002]);
  assert.deepEqual(r.items.map((i) => [i.id, i.candidates.map((c) => c.id)]), [[6002, [6001, 6003]]]);
  assert.deepEqual(r.recheck, [6002]);
  // Sans voisine : relue quand même (à marquer examinée de nouveau), aucun élément pour l'IA
  const none = pairsToCheck(rows, {}, [], {}, [6002]);
  assert.equal(none.items.length, 0);
  assert.deepEqual(none.recheck, [6002]);
  // Deux news relues voisines l'une de l'autre : la paire n'est posée qu'une fois
  const both = pairsToCheck(rows, {}, [], { "6002": [[6001, 0.9]] }, [6001, 6002]);
  assert.deepEqual(both.items.map((i) => [i.id, i.candidates.map((c) => c.id)]), [[6002, [6001]]]);
  assert.deepEqual(both.recheck.sort(), [6001, 6002]);
});
