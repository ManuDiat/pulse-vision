// Choix des doublons possibles pour la passe de rattrapage (fonction pure, sans base, testable).
import { makeIdf, nearest, textWords, titleWords, type Doc } from "./similar";

/** Au plus 5 news proposées par news examinée, et 150 news à départager par passage (le reste attend le suivant). */
const MAX_CANDIDATES = 5;
export const MAX_ITEMS = 150;
/** La base refuse de fusionner deux news séparées de plus de 5 jours. */
const MAX_GAP_MS = 5 * 86400_000;

export type RegroupRow = [
  id: number,
  title: string,
  titleFr: string,
  summaryFr: string | null,
  firstAt: string,
  checkedAt: string | null,
  sourceCount: number,
];

type Cand = { id: number; title_fr: string; summary_fr: string | null; first_at: string; source_count: number };
export type RegroupItem = Cand & { candidates: Cand[] };

const cand = (r: RegroupRow): Cand => ({ id: r[0], title_fr: r[2], summary_fr: r[3], first_at: r[4], source_count: r[6] });

/**
 * Chaque news jamais examinée est comparée à toutes les autres. Entre deux news jamais examinées,
 * seule la plus récente (id le plus grand) propose l'autre : une paire n'est posée qu'une fois.
 * `deferred` : news jamais examinées laissées pour le passage suivant (au-delà de MAX_ITEMS).
 */
export function pairsToCheck(rows: RegroupRow[]): { items: RegroupItem[]; deferred: Set<number> } {
  const docs = new Map<number, { r: RegroupRow; doc: Doc; at: number }>();
  for (const r of rows)
    docs.set(r[0], { r, at: Date.parse(r[4]), doc: { id: r[0], titles: [titleWords(r[1]), titleWords(r[2])], text: textWords(r[1], r[2], r[3]) } });
  const pool = [...docs.values()].map((x) => x.doc);
  const idf = makeIdf(pool.map((d) => d.text));
  const items: RegroupItem[] = [];
  const deferred = new Set<number>();
  // Les plus récentes d'abord : ce sont celles qu'Emmanuel voit dans le Fil
  const fresh = rows.filter((r) => !r[5]).sort((a, b) => Date.parse(b[4]) - Date.parse(a[4]));
  for (const r of fresh) {
    const me = docs.get(r[0])!;
    const near = nearest(me.doc, pool, idf, MAX_CANDIDATES, (d) => {
      const o = docs.get(d.id)!;
      if (Math.abs(o.at - me.at) > MAX_GAP_MS) return false;
      return !!o.r[5] || d.id < r[0];
    });
    if (!near.length) continue;
    if (items.length >= MAX_ITEMS) {
      deferred.add(r[0]);
      continue;
    }
    items.push({ ...cand(r), candidates: near.map((d) => cand(docs.get(d.id)!.r)) });
  }
  return { items, deferred };
}
