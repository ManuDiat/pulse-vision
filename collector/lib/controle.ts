// Jeu de contrôle daté (vague 1) : fonctions pures, sans base, pour mesurer la notation et le rattachement X.
// Chaque mesure rend un numérateur et un dénominateur : jamais un pourcentage seul.

export type Side = "reglage" | "test";
export type LabelSource = "vote" | "annotation" | "consigne";

export type JeuItem = {
  kind: "notation" | "xlink";
  /** La news (pour xlink : la news candidate), telle qu'au moment de la construction du jeu */
  cluster_id: number;
  /** Premier article de la news : il suit les fusions, on retrouve ainsi la news actuelle */
  article_id: number | null;
  tweet_id?: string | null;
  /** xlink : la news « post X seul » du post à la construction du jeu (information) */
  post_cluster_id?: number | null;
  /** notation : 1 / -1 ; xlink : 1 (même événement) / 0 ; null : à annoter */
  expected: number | null;
  side: Side;
  event_group: string;
  label_source: LabelSource | null;
  label_at: string | null;
  item_at: string;
  note?: string | null;
  /** Aide à la lecture (titre français de la news, début du post) : jamais utilisé par les mesures */
  titre?: string;
  post?: string;
};

export type Jeu = { version: string; construit_le: string; regles: Record<string, string>; items: JeuItem[] };

/** État actuel d'une news, lu en base (ou dans un instantané) */
export type News = {
  id: number;
  firstSeen: number;
  firstAt: number;
  scoredAt: number | null;
  fit: number | null;
  verdict: number | null;
  xOnly: boolean;
  sourceCount: number;
};

export type Ratio = { metric: string; side: Side; num: number; den: number; details?: Record<string, unknown> };

// ---------- Côté réglage / test ----------

/** Origine des blocs de 24 h. Bloc pair = test, bloc impair = réglage (règle figée avec le jeu v1). */
export const SPLIT_ORIGIN = Date.parse("2026-11-27T12:00:00Z");
const DAY = 86_400_000;
/**
 * Plancher des quasi-doublons. Depuis 0066, control_near_pairs applique déjà le seuil de chaque paire (0,93 entre
 * textes d'origine, 0,937 entre deux empreintes françaises) ; ce plancher ne sert plus qu'aux instantanés anciens.
 */
export const NEAR_MIN = 0.93;

export function sideOf(groupStart: number): Side {
  const block = Math.floor((groupStart - SPLIT_ORIGIN) / DAY);
  return ((block % 2) + 2) % 2 === 0 ? "test" : "reglage";
}

/** Groupes d'événement : composantes connexes des arêtes (quasi-doublons, liens de sens, paires du jeu). */
export function eventGroups(edges: Iterable<[number, number]>) {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    // compression du chemin
    let y = x;
    while (y !== r) {
      const next = parent.get(y)!;
      parent.set(y, r);
      y = next;
    }
    if (!parent.has(r)) parent.set(r, r);
    return r;
  };
  for (const [a, b] of edges) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb));
  }
  return find;
}

/**
 * Côté de chaque news : date du groupe = première collecte d'un de ses membres connus.
 * Une news hors de toute arête forme son propre groupe.
 */
export function sidesFor(news: Map<number, News>, edges: [number, number][]) {
  const find = eventGroups(edges);
  const start = new Map<number, number>();
  for (const n of news.values()) {
    const g = find(n.id);
    start.set(g, Math.min(start.get(g) ?? Infinity, n.firstSeen));
  }
  return {
    group: (id: number) => find(id),
    side: (id: number): Side => {
      const s = start.get(find(id)) ?? news.get(id)?.firstSeen;
      return sideOf(s ?? SPLIT_ORIGIN);
    },
  };
}

// ---------- Mesures ----------

const label = (it: JeuItem, side: Side) => it.side === side && it.expected !== null;

/**
 * Accord fit IA / vote : un vote « intéressant » (1) attend fit >= 2, un vote « pas mon goût » (-1) attend fit <= 1.
 * « aveugle » : seulement les news notées avant le vote (sinon le vote a pu servir d'exemple de goût à la notation).
 */
export function agreement(items: JeuItem[], side: Side, newsOf: (it: JeuItem) => News | undefined): Ratio[] {
  const all = { num: 0, den: 0 };
  const blind = { num: 0, den: 0 };
  const pos = { num: 0, den: 0 };
  const neg = { num: 0, den: 0 };
  const missing: number[] = [];
  for (const it of items) {
    if (it.kind !== "notation" || !label(it, side)) continue;
    const n = newsOf(it);
    if (!n || n.fit === null) {
      missing.push(it.cluster_id);
      continue;
    }
    const ok = it.expected === 1 ? n.fit >= 2 : n.fit <= 1;
    const add = (r: { num: number; den: number }) => {
      r.den++;
      if (ok) r.num++;
    };
    add(all);
    add(it.expected === 1 ? pos : neg);
    const labelAt = it.label_at ? Date.parse(it.label_at) : null;
    if (n.scoredAt !== null && labelAt !== null && n.scoredAt < labelAt) add(blind);
  }
  return [
    { metric: "accord_fit_vote", side, ...all, details: { positifs: [pos.num, pos.den], negatifs: [neg.num, neg.den], introuvables: missing } },
    { metric: "accord_fit_vote_aveugle", side, ...blind },
  ];
}

/** Stabilité : parmi les paires de quasi-doublons (>= 0,93) toutes deux notées, la part notée différemment. */
export function stability(pairs: [number, number, number][], news: Map<number, News>, sideOfNews: (id: number) => Side, side: Side): Ratio {
  let den = 0;
  let num = 0;
  let gap2 = 0;
  for (const [a, b, sim] of pairs) {
    if (sim < NEAR_MIN) continue;
    const na = news.get(a);
    const nb = news.get(b);
    if (!na || !nb || na.fit === null || nb.fit === null || sideOfNews(a) !== side) continue;
    den++;
    if (na.fit !== nb.fit) num++;
    if (Math.abs(na.fit - nb.fit) >= 2) gap2++;
  }
  return { metric: "stabilite_quasi_doublons_ecart", side, num, den, details: { ecart_2_ou_plus: gap2 } };
}

/**
 * Plafond de couverture du pré-tri par voisines : parmi les news notées (avec empreinte), la part qui avait déjà une
 * voisine >= 0,93 notée avant elle. C'est le maximum qu'un pré-tri par voisines pourrait couvrir.
 */
export function neighbourCeiling(pairs: [number, number, number][], news: Map<number, News>, embedded: Set<number>, sideOfNews: (id: number) => Side, side: Side): Ratio {
  const neigh = new Map<number, number[]>();
  for (const [a, b, sim] of pairs) {
    if (sim < NEAR_MIN) continue;
    (neigh.get(a) ?? neigh.set(a, []).get(a)!).push(b);
    (neigh.get(b) ?? neigh.set(b, []).get(b)!).push(a);
  }
  let num = 0;
  let den = 0;
  for (const n of news.values()) {
    if (n.fit === null || n.scoredAt === null || !embedded.has(n.id) || sideOfNews(n.id) !== side) continue;
    den++;
    const before = (neigh.get(n.id) ?? []).some((o) => {
      const m = news.get(o);
      return !!m && m.fit !== null && m.scoredAt !== null && m.scoredAt < n.scoredAt!;
    });
    if (before) num++;
  }
  return { metric: "plafond_pretri_voisines", side, num, den };
}

/** Fenêtre de l'étape xlink (ai/xlink-match.ts et xlink_recent) */
const BEFORE_MS = 72 * 3600_000;
const AFTER_MS = 48 * 3600_000;
/** Un post X n'est plus proposé au rattachement 48 h après sa première date */
const POST_LIFE_MS = 48 * 3600_000;

/**
 * Rattachement X sur les paires étiquetées : rappel = paires « même événement » réunies / paires « même événement » ;
 * précision = paires réunies étiquetées « même événement » / paires réunies. Plafond (fenêtre) : part des paires
 * « même événement » que l'étape xlink pouvait proposer (news d'articles, dans la fenêtre, notée à temps).
 * `candidates` (facultatif) : pour chaque post, les news que la règle de mots proposerait aujourd'hui.
 */
export function xlinkMetrics(
  items: JeuItem[],
  side: Side,
  postCluster: (tweet: string) => number | undefined,
  newsCluster: (it: JeuItem) => number | undefined,
  news: Map<number, News>,
  candidates?: (tweet: string) => Set<number> | undefined,
): Ratio[] {
  const recall = { num: 0, den: 0 };
  const precision = { num: 0, den: 0 };
  const window = { num: 0, den: 0 };
  const words = { num: 0, den: 0 };
  const missing: string[] = [];
  for (const it of items) {
    if (it.kind !== "xlink" || !label(it, side) || !it.tweet_id) continue;
    const pc = postCluster(it.tweet_id);
    const nc = newsCluster(it);
    if (pc === undefined || nc === undefined) {
      missing.push(it.tweet_id);
      continue;
    }
    const together = pc === nc;
    if (it.expected === 1) {
      recall.den++;
      if (together) recall.num++;
    }
    if (together) {
      precision.den++;
      if (it.expected === 1) precision.num++;
    }
    if (it.expected === 1) {
      const p = news.get(pc);
      const n = news.get(nc);
      // Déjà réunis : la fenêtre a forcément été franchie (rattachement fait)
      const reachable =
        together ||
        (!!p &&
          !!n &&
          !n.xOnly &&
          n.sourceCount > 0 &&
          n.firstAt >= p.firstAt - BEFORE_MS &&
          n.firstAt <= p.firstAt + AFTER_MS &&
          n.scoredAt !== null &&
          n.scoredAt <= p.firstAt + POST_LIFE_MS);
      window.den++;
      if (reachable) window.num++;
      const c = candidates?.(it.tweet_id);
      if (c) {
        words.den++;
        if (together || c.has(nc)) words.num++;
      }
    }
  }
  const out: Ratio[] = [
    { metric: "xlink_rappel", side, ...recall, details: { introuvables: missing } },
    { metric: "xlink_precision", side, ...precision },
    { metric: "xlink_plafond_fenetre", side, ...window },
  ];
  if (candidates) out.push({ metric: "xlink_plafond_mots", side, ...words });
  return out;
}

export const pct = (r: { num: number; den: number }) => (r.den ? `${Math.round((100 * r.num) / r.den)} %` : "non mesurable");
export const show = (r: Ratio) => `${r.side.padEnd(7)} ${r.metric.padEnd(32)} ${String(r.num).padStart(5)} / ${String(r.den).padEnd(5)} (${pct(r)})`;
