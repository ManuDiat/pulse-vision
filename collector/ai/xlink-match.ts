// Rapprochement des posts X seuls et des news par les mots de leurs titres (fonction pure, sans base).
import { normalizeTitle, titleTokens } from "../lib/text";

/** Au plus 5 news proposées par post */
const MAX_CANDIDATES = 5;
/** Fenêtre : la news paraît au plus 72 h avant le post ou 48 h après */
const BEFORE_MS = 72 * 3600_000;
const AFTER_MS = 48 * 3600_000;
/** Part (pondérée) des mots rares du titre le plus court retrouvée dans l'autre */
const MIN_SCORE = 0.3;

export type XRow = [id: number, title: string, titleFr: string, firstAt: string, checkedAt: string | null];
export type NewsRow = [id: number, title: string, titleFr: string, firstAt: string, sourceCount: number, scoredAt: string];

// Racine grossière : « contre-attaque » et « contre-attaquent », « countersues » et « countersuing » se rejoignent
const stem = (w: string) => (w.length > 6 ? w.slice(0, 6) : w);
const words = (t: string | null) =>
  new Set([...titleTokens(normalizeTitle((t ?? "").replace(/^@\w+\s*:\s*/, "")))].map(stem));

/** Pour chaque post X seul, les news proches notées depuis son dernier examen (fonction pure, testable). */
export function matchPosts(xs: XRow[], newsRows: NewsRow[]) {
  const news = newsRows.map((n) => ({ n, w: new Set([...words(n[1]), ...words(n[2])]), at: Date.parse(n[3]), scored: Date.parse(n[5]) }));

  // Poids des mots : un mot présent dans beaucoup de titres (« IA », « agents », « modèles ») compte peu
  const df = new Map<string, number>();
  for (const x of news) for (const w of x.w) df.set(w, (df.get(w) ?? 0) + 1);
  const N = news.length + 1;
  const idf = (w: string) => Math.log(N / (1 + (df.get(w) ?? 0)));
  const weight = (s: Set<string>) => [...s].reduce((t, w) => t + idf(w), 0);
  const weighted = news.map((n) => ({ ...n, weight: weight(n.w) }));

  const items: { id: number; post: string; title_fr: string; candidates: { id: number; title: string; title_fr: string; source_count: number }[] }[] = [];
  for (const x of xs) {
    const mine = new Set([...words(x[1]), ...words(x[2])]);
    const myWeight = weight(mine);
    const at = Date.parse(x[3]);
    const checked = x[4] ? Date.parse(x[4]) : -Infinity;
    const found = weighted
      .filter((n) => n.scored > checked && n.at >= at - BEFORE_MS && n.at <= at + AFTER_MS)
      .map((n) => {
        const shared = [...mine].filter((w) => n.w.has(w));
        const score = shared.length < 2 ? 0 : weight(new Set(shared)) / Math.min(myWeight, n.weight);
        return { n, score };
      })
      .filter((c) => c.score >= MIN_SCORE)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_CANDIDATES);
    if (found.length)
      items.push({
        id: x[0],
        post: x[1],
        title_fr: x[2],
        candidates: found.map(({ n }) => ({ id: n.n[0], title: n.n[1], title_fr: n.n[2], source_count: n.n[4] })),
      });
  }
  return items;
}
