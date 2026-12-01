// Choix des doublons possibles pour la passe de rattrapage (fonction pure, sans base, testable).
import { makeIdf, nearest, textWords, titleWords, type Doc } from "./similar";
import { symmetricNeighbours, withFrenchNeighbours, type FrNeighbour } from "./voisines-fr";

/**
 * Au plus 5 news proposées par news examinée (mots et sens au seuil), plus 3 voisines françaises par rang
 * (voisines-fr.ts, migration 0068), et 400 news à départager par passage (le reste attend le suivant).
 * 400 depuis le passage à un tri toutes les 4 h (1er/12) : à 150, la file grossissait (423 en attente, dont 80 de
 * plus de 48 h qui seraient sorties de la fenêtre de 72 h sans examen). Le volume par jour ne change pas (chaque news
 * n'est examinée qu'une fois) ; seules les parts Haiku de l'étape 6 sont plus nombreuses par passage (~90 Ko chacune).
 */
const MAX_CANDIDATES = 5;
export const MAX_ITEMS = 400;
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
 * `sem` : voisines par le sens (empreintes, similarité ≥ 0,93, ou 0,937 entre deux empreintes françaises,
 * calculées par la base), proposées en premier, puis complétées par les voisines par les mots. Mêmes règles pour
 * les deux voies.
 * `semFr` : voisines françaises par rang (3 au plus par news, similarité ≥ 0,88), AJOUTÉES après ces 5 places,
 * sans doublon et avec les mêmes règles (une news jamais examinée peut ainsi être envoyée pour elles seules).
 * `frRecheck` : news déjà examinées dont l'empreinte française est arrivée APRÈS l'examen (le cas courant : la passe
 * suit la notation, l'empreinte française est calculée au passage suivant du job embed). Elles sont relues une
 * fois, avec leurs seules voisines françaises (les mots ont déjà été vus), après les news jamais examinées.
 * Entre deux news relues, seule celle d'id le plus grand propose l'autre. `recheck` : celles relues ce passage-ci
 * (à marquer examinées si rien n'est proposé) ; les autres attendent le passage suivant.
 */
/** Au plus 4 voisines par le sens, le reste des places va aux voisines par les mots */
const MAX_SENSE = 4;

export function pairsToCheck(
  rows: RegroupRow[],
  sem: Record<string, number[]> = {},
  semSkipped: number[] = [],
  semFr: Record<string, FrNeighbour[]> = {},
  frRecheck: number[] = [],
): { items: RegroupItem[]; deferred: Set<number>; recheck: number[] } {
  // Voisinage par le sens rendu symétrique : si A voit B, B voit A (l'index ne le garantit pas)
  const sense = new Map<number, Set<number>>();
  const link = (a: number, b: number) => (sense.get(a) ?? sense.set(a, new Set()).get(a)!).add(b);
  for (const [k, ids] of Object.entries(sem)) for (const id of ids) {
    link(Number(k), id);
    link(id, Number(k));
  }
  const frSense = symmetricNeighbours(semFr);
  const docs = new Map<number, { r: RegroupRow; doc: Doc; at: number }>();
  for (const r of rows)
    docs.set(r[0], { r, at: Date.parse(r[4]), doc: { id: r[0], titles: [titleWords(r[1]), titleWords(r[2])], text: textWords(r[1], r[2], r[3]) } });
  const pool = [...docs.values()].map((x) => x.doc);
  const idf = makeIdf(pool.map((d) => d.text));
  const items: RegroupItem[] = [];
  // News avec empreinte que la base n'a pas pu comparer par le sens ce passage-ci : gardées pour le suivant
  const deferred = new Set<number>(semSkipped);
  // Les plus récentes d'abord : ce sont celles qu'Emmanuel voit dans le Fil
  const fresh = rows.filter((r) => !r[5]).sort((a, b) => Date.parse(b[4]) - Date.parse(a[4]));
  for (const r of fresh) {
    if (deferred.has(r[0])) continue;
    const me = docs.get(r[0])!;
    const allowed = (id: number) => {
      const o = docs.get(id);
      if (!o || id === r[0] || Math.abs(o.at - me.at) > MAX_GAP_MS) return false;
      return !!o.r[5] || id < r[0];
    };
    const bySense = [...(sense.get(r[0]) ?? [])].filter(allowed).slice(0, MAX_SENSE);
    const byWords = nearest(me.doc, pool, idf, MAX_CANDIDATES, (d) => allowed(d.id), true).map((d) => d.id);
    const base = [...new Set([...bySense, ...byWords])].slice(0, MAX_CANDIDATES);
    const near = withFrenchNeighbours(base, frSense.get(r[0]), allowed).map((id) => docs.get(id)!.doc);
    if (!near.length) continue;
    if (items.length >= MAX_ITEMS) {
      deferred.add(r[0]);
      continue;
    }
    items.push({ ...cand(r), candidates: near.map((d) => cand(docs.get(d.id)!.r)) });
  }
  // Relecture par les voisines françaises des news déjà examinées
  const again = new Set(frRecheck.filter((id) => docs.get(id)?.r[5]));
  const recheck: number[] = [];
  const later = [...again].map((id) => docs.get(id)!).sort((a, b) => b.at - a.at);
  for (const me of later) {
    const id0 = me.r[0];
    const allowed = (id: number) => {
      const o = docs.get(id);
      if (!o || id === id0 || Math.abs(o.at - me.at) > MAX_GAP_MS || !o.r[5]) return false;
      return !again.has(id) || id < id0;
    };
    const near = withFrenchNeighbours([], frSense.get(id0), allowed);
    if (near.length && items.length >= MAX_ITEMS) continue;
    recheck.push(id0);
    if (near.length) items.push({ ...cand(me.r), candidates: near.map((id) => cand(docs.get(id)!.r)) });
  }
  return { items, deferred, recheck };
}
