// Rapprochement des posts X seuls et des news par les mots de leurs titres (fonction pure, sans base).
// Vague 2 (mesures du 01/12 sur 7 jours, 64 passages) : les titres français écrits par l'IA sont aussi comparés
// lettre à lettre (trigrammes, comme pg_trgm). Cela retire les candidates sans rapport (−13 % de posts envoyés
// à l'IA) et ajoute la news la plus proche quand elle est nettement proche, même si la règle de mots l'avait ratée.
// Les empreintes de sens des posts X (texte brut du post) ont été essayées : trop bruitées, pas retenues.
// Vague 3 (0068) : les empreintes calculées sur le texte FRANÇAIS du post et de la news, elles, rapprochent bien les
// deux : les 3 news les plus proches par l'empreinte (similarité >= 0,88) sont ajoutées après les candidates des mots.
import { normalizeTitle, titleTokens, trigrams } from "../lib/text";
import { withFrenchNeighbours, type FrNeighbour } from "./voisines-fr";

/** Au plus 5 news proposées par post par les mots et les titres (plus 3 voisines françaises, voisines-fr.ts) */
const MAX_CANDIDATES = 5;
/** Fenêtre : la news paraît au plus 72 h avant le post ou 48 h après */
const BEFORE_MS = 72 * 3600_000;
const AFTER_MS = 48 * 3600_000;
/** Part (pondérée) des mots rares du titre le plus court retrouvée dans l'autre */
const MIN_SCORE = 0.3;
/**
 * Titres français trop différents (similarité de trigrammes sous ce seuil) : la candidate des mots est retirée.
 * Sur 7 jours, 49 candidates sous 0,10, toutes fausses à la relecture.
 */
export const MIN_TITLE_SIM = 0.1;
/**
 * La news dont le titre français est le plus proche de celui du post est proposée en plus si la similarité atteint
 * ce seuil. Sur 7 jours : 23 posts de plus à 0,35 (environ 1 sur 3 juste) ; à 0,30, 51 de plus pour 1 sur 10.
 */
export const TITLE_SIM = 0.35;

export type XRow = [id: number, title: string, titleFr: string, firstAt: string, checkedAt: string | null];
export type NewsRow = [id: number, title: string, titleFr: string, firstAt: string, sourceCount: number, scoredAt: string];

// Racine grossière : « contre-attaque » et « contre-attaquent », « countersues » et « countersuing » se rejoignent
const stem = (w: string) => (w.length > 6 ? w.slice(0, 6) : w);
const words = (t: string | null) =>
  new Set([...titleTokens(normalizeTitle((t ?? "").replace(/^@\w+\s*:\s*/, "")))].map(stem));

/**
 * Pour chaque post X seul, les news proches notées depuis son dernier examen (fonction pure, testable).
 * `semFr` : { id du post: [[id news, similarité], …] }, voisines françaises par rang calculées par la base
 * (xlink_recent, 0068) ; gardées si la news est dans la fenêtre et notée depuis le dernier examen du post.
 * `frNew` : posts dont l'empreinte française est arrivée depuis leur dernier examen (le cas courant : le post est
 * examiné juste après sa notation, son empreinte française est calculée au passage suivant du job embed) ; leurs
 * voisines françaises sont alors toutes nouvelles, même notées avant cet examen.
 */
export function matchPosts(xs: XRow[], newsRows: NewsRow[], semFr: Record<string, FrNeighbour[]> = {}, frNew: Iterable<number> = []) {
  const news = newsRows.map((n) => ({ n, w: new Set([...words(n[1]), ...words(n[2])]), at: Date.parse(n[3]), scored: Date.parse(n[5]) }));

  // Poids des mots : un mot présent dans beaucoup de titres (« IA », « agents », « modèles ») compte peu
  const df = new Map<string, number>();
  for (const x of news) for (const w of x.w) df.set(w, (df.get(w) ?? 0) + 1);
  const N = news.length + 1;
  const idf = (w: string) => Math.log(N / (1 + (df.get(w) ?? 0)));
  const weight = (s: Set<string>) => [...s].reduce((t, w) => t + idf(w), 0);
  const weighted = news.map((n, i) => ({ ...n, i, weight: weight(n.w) }));
  const byId = new Map(weighted.map((n) => [n.n[0], n]));
  const freshFr = new Set(frNew);

  const items: { id: number; post: string; title_fr: string; candidates: { id: number; title: string; title_fr: string; source_count: number }[] }[] = [];
  // Trigrammes des titres français : index trigramme → news, pour ne compter que les trigrammes communs
  const gramSize = new Int32Array(weighted.length);
  const postings = new Map<string, number[]>();
  weighted.forEach((n, i) => {
    const g = trigrams(n.n[2] ?? "");
    gramSize[i] = g.size;
    for (const t of g) {
      const list = postings.get(t);
      if (list) list.push(i);
      else postings.set(t, [i]);
    }
  });
  const common = new Int32Array(weighted.length);
  for (const x of xs) {
    const mine = new Set([...words(x[1]), ...words(x[2])]);
    const myWeight = weight(mine);
    const myGrams = trigrams(x[2] ?? "");
    const at = Date.parse(x[3]);
    const checked = x[4] ? Date.parse(x[4]) : -Infinity;
    const inWindow = weighted.filter((n) => n.at >= at - BEFORE_MS && n.at <= at + AFTER_MS);
    // Similarité des titres français (même calcul que trigramSimilarity, via l'index)
    common.fill(0);
    for (const t of myGrams) for (const i of postings.get(t) ?? []) common[i]++;
    const sim = (n: (typeof weighted)[number]) => {
      const c = common[n.i];
      return c === 0 ? 0 : c / (myGrams.size + gramSize[n.i] - c);
    };
    const found = inWindow
      .filter((n) => n.scored > checked)
      .map((n) => {
        const shared = [...mine].filter((w) => n.w.has(w));
        const score = shared.length < 2 ? 0 : weight(new Set(shared)) / Math.min(myWeight, n.weight);
        return { n, score };
      })
      .filter((c) => c.score >= MIN_SCORE && sim(c.n) >= MIN_TITLE_SIM)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_CANDIDATES);
    // La news au titre le plus proche, parmi toutes celles de la fenêtre : proposée si elle est nouvelle pour ce post
    let best: { n: (typeof weighted)[number]; s: number } | null = null;
    for (const n of inWindow) {
      const s = sim(n);
      if (s >= TITLE_SIM && (!best || s > best.s)) best = { n, s };
    }
    const top = best?.n;
    if (top && top.scored > checked && !found.some((c) => c.n === top)) {
      if (found.length >= MAX_CANDIDATES) found.pop();
      found.push({ n: top, score: 0 });
    }
    const ids = withFrenchNeighbours(
      found.map((c) => c.n.n[0]),
      semFr[String(x[0])],
      (id) => {
        const n = byId.get(id);
        return !!n && n.at >= at - BEFORE_MS && n.at <= at + AFTER_MS && (n.scored > checked || freshFr.has(x[0]));
      },
    );
    if (ids.length)
      items.push({
        id: x[0],
        post: x[1],
        title_fr: x[2],
        candidates: ids.map((id) => byId.get(id)!.n).map((n) => ({ id: n[0], title: n[1], title_fr: n[2], source_count: n[4] })),
      });
  }
  return items;
}
