// Tests sans base : npx tsx --test lib/regroup-match.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { pairsToCheck, type RegroupRow } from "../ai/regroup-match";

const at = "2026-11-30T12:00:00Z";
const row = (id: number, title: string, titleFr: string, summary: string, checked: string | null = at): RegroupRow => [id, title, titleFr, summary, at, checked, 3];

// Un gros sujet : tous ses mots reviennent dans une dizaine de news, aucun n'est « rare »
const VOCAB = "Dario Amodei Anthropic publie essai demande Congrès régulation fédérale pointe confirme report pré-entraînement prochain modèle filtres sécurité";
function corpus(): RegroupRow[] {
  const rows: RegroupRow[] = [];
  for (let i = 0; i < 1500; i++) rows.push(row(10000 + i, `Sujet ${i}`, `Brève numéro ${i} : mot${i}a mot${i}b`, `Résumé mot${i}c mot${i}d mot${i}e`));
  // Chaque épisode n'en reprend qu'un tiers : ce sont des faits voisins, pas le même récit
  const words = VOCAB.split(" ");
  for (let i = 0; i < 30; i++)
    rows.push(row(2000 + i, `Épisode ${i}`, `Épisode ${i} : avis${i}`, `${words.filter((_, k) => k % 3 === i % 3).join(" ")} autre${i}`));
  return rows;
}

test("rattrapage : deux récits du même fait sur un gros sujet sont proposés, même sans mot rare", () => {
  const rows = corpus();
  rows.push(
    row(3001, "Amodei essai", "Anthropic retarde sa prochaine sortie",
      "Dario Amodei publie un essai : Anthropic confirme le report du pré-entraînement de son prochain modèle, filtres de sécurité."),
    row(3002, "阿莫迪呼吁加强前沿", "Le patron d'Anthropic veut une régulation fédérale",
      "Dans un essai, Dario Amodei demande au Congrès une régulation fédérale et confirme le report du pré-entraînement du prochain modèle.", null),
  );
  const it = pairsToCheck(rows).items.find((i) => i.id === 3002);
  assert.ok(it, "la news en chinois doit avoir des candidates");
  assert.ok(it.candidates.some((c) => c.id === 3001));
});

test("rattrapage : deux news sans rapport ne sont pas proposées", () => {
  const rows = corpus();
  rows.push(row(3003, "Samsung humanoid", "Samsung dévoilera son premier humanoïde au CES", "Samsung prépare un robot humanoïde pour les usines.", null));
  assert.equal(pairsToCheck(rows).items.find((i) => i.id === 3003), undefined);
});
