// Jeu de contrôle daté (vague 1) : mesurer la notation et le rattachement X avant et après chaque changement.
// Clé secrète requise (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY), lecture seule sauf --enregistrer.
// Usage :
//   npm run controle -- mesurer [--cote test|reglage|tous] [--methode nom] [--version jeu-v1] [--enregistrer]
//       calcule les mesures sur le côté test (par défaut) ; n'écrit dans control_results qu'avec --enregistrer.
//       Exemples et étiquettes lus dans control_items (annotations de Réglages > Contrôle comprises ; un
//       « Je ne sais pas » reste sans étiquette, donc hors mesures)
//   npm run controle -- mesurer --fichier controle/jeu-v1.json [--instantane fichier.json]
//       repli hors ligne : le jeu lu dans le fichier (sans les annotations du site) ; avec --instantane, le calcul
//       se fait sur un instantané de la base (sans clé) ; un instantané partiel ne donne pas le plafond de pré-tri
//   npm run controle -- proposer [controle/candidats.json] [--paires 40] [--news 20] [--jours 4]
//       propose des paires post X / news et des news à faire étiqueter par Emmanuel (rien n'est écrit en base)
//   npm run controle -- comparer [--instant ISO] [--jours 30] [--methode evenements-R-v1] [--enregistrer]
//       notation par événement (migration 0060) : ancien rang (rank_snapshots, ramené aux événements, première
//       occurrence) contre rang miroir R au même instant (top 20, top 50), désaccords de note entre quasi-doublons
//       avant et après, news fusionnées, paires ambiguës, profils en conflit ; chaque mesure en numérateur / dénominateur
// Règles de construction du jeu (côtés, groupes d'événement) : champ « regles » de controle/jeu-v1.json.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { db, must } from "../lib/db";
import { isMain } from "../lib/cli";
import {
  agreement,
  neighbourCeiling,
  show,
  sidesFor,
  stability,
  xlinkMetrics,
  NEAR_MIN,
  type Jeu,
  type JeuItem,
  type News,
  type Ratio,
  type Side,
} from "../lib/controle";
import { matchPosts, type NewsRow, type XRow } from "../ai/xlink-match";
import { pairSummary } from "../ai/events";
import { collapseToEvents, topOverlap } from "../lib/events";

const DAY = 86_400_000;

type Data = {
  news: Map<number, News>;
  titles: Map<number, { title: string; titleFr: string | null; category: string | null }>;
  embedded: Set<number> | null;
  pairs: [number, number, number][];
  links: [number, number][];
  articleCluster: Map<number, number>;
  tweetCluster: Map<string, number>;
  partial: boolean;
};

const ts = (s: string | null) => (s ? Date.parse(s) : null);

/** Lecture paginée (PostgREST rend 1000 lignes au plus par appel) */
async function pages<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await page(from, from + 999), what) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function inChunks<T>(ids: (number | string)[], fetch: (chunk: (number | string)[]) => Promise<T[]>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 200) out.push(...(await fetch(ids.slice(i, i + 200))));
  return out;
}

type ClusterRow = {
  id: number;
  title: string;
  title_fr: string | null;
  category: string | null;
  first_seen_at: string;
  first_at: string;
  scored_at: string | null;
  profile_fit: number | null;
  verdict: number | null;
  x_only: boolean;
  source_count: number;
};

/** Charge l'état actuel de la base (60 jours ; les empreintes sont gardées 30 jours). */
async function loadLive(jeu: Jeu | null, days = 60): Promise<Data> {
  const since = new Date(Date.now() - days * DAY).toISOString();
  const c = db();
  const rows = await pages<ClusterRow>("lecture des news", (f, t) =>
    c
      .from("clusters")
      .select("id,title,title_fr,category,first_seen_at,first_at,scored_at,profile_fit,verdict,x_only,source_count")
      .gte("first_seen_at", since)
      .order("id")
      .range(f, t),
  );
  const news = new Map<number, News>();
  const titles: Data["titles"] = new Map();
  for (const r of rows) {
    news.set(r.id, {
      id: r.id,
      firstSeen: Date.parse(r.first_seen_at),
      firstAt: Date.parse(r.first_at),
      scoredAt: ts(r.scored_at),
      fit: r.profile_fit,
      verdict: r.verdict,
      xOnly: r.x_only,
      sourceCount: r.source_count,
    });
    titles.set(r.id, { title: r.title, titleFr: r.title_fr, category: r.category });
  }
  const embedded = new Set(
    (await pages<{ cluster_id: number }>("lecture des empreintes", (f, t) => c.from("cluster_embeddings").select("cluster_id").order("cluster_id").range(f, t))).map(
      (r) => r.cluster_id,
    ),
  );
  const pairs = (
    await pages<{ a: number; b: number; similarity: number }>("quasi-doublons", (f, t) =>
      // Seuil choisi par la base pour chaque paire (0068) : 0,93 entre textes d'origine, 0,937 entre deux empreintes françaises
      c.rpc("control_near_pairs", { p_min: null, p_since: since, p_k: 10 }).order("a").order("b").range(f, t),
    )
  ).map((p) => [p.a, p.b, p.similarity] as [number, number, number]);
  const links = (await pages<{ a: number; b: number }>("liens de sens", (f, t) => c.from("semantic_links").select("a,b").order("a").order("b").range(f, t))).map(
    (l) => [l.a, l.b] as [number, number],
  );
  const articleCluster = new Map<number, number>();
  const tweetCluster = new Map<string, number>();
  if (jeu) {
    const anchors = [...new Set(jeu.items.map((i) => i.article_id).filter((a): a is number => a !== null))];
    for (const a of await inChunks(anchors, async (ch) => must(await c.from("articles").select("id,cluster_id").in("id", ch), "articles du jeu") as { id: number; cluster_id: number }[]))
      articleCluster.set(a.id, a.cluster_id);
    const tweets = [...new Set(jeu.items.map((i) => i.tweet_id).filter((t): t is string => !!t))];
    const xs = await inChunks(tweets, async (ch) => must(await c.from("x_posts").select("tweet_id,article_id").in("tweet_id", ch), "posts X du jeu") as { tweet_id: string; article_id: number }[]);
    const arts = await inChunks(
      xs.map((x) => x.article_id),
      async (ch) => must(await c.from("articles").select("id,cluster_id").in("id", ch), "articles des posts") as { id: number; cluster_id: number }[],
    );
    const artMap = new Map(arts.map((a) => [a.id, a.cluster_id]));
    for (const x of xs) if (artMap.has(x.article_id)) tweetCluster.set(x.tweet_id, artMap.get(x.article_id)!);
  }
  return { news, titles, embedded, pairs, links, articleCluster, tweetCluster, partial: false };
}

/**
 * Instantané (sans clé) : { origin, partiel, clusters: [[id, firstSeen, firstAt, scoredAt|null, fit|null, verdict|null, xOnly 0/1, sourceCount]],
 * pairs: [[a, b, sim]], links: [[a, b]], articles: { id: cluster }, tweets: { tweet: cluster } } ; dates en minutes depuis origin.
 */
function loadSnapshot(file: string): Data {
  const s = JSON.parse(readFileSync(file, "utf8")) as {
    origin: string;
    partiel?: boolean;
    clusters: [number, number, number, number | null, number | null, number | null, number, number][];
    embedded?: number[];
    pairs: [number, number, number][];
    links?: [number, number][];
    articles: Record<string, number>;
    tweets: Record<string, number>;
  };
  const o = Date.parse(s.origin);
  const t = (m: number | null) => (m === null ? null : o + m * 60_000);
  const news = new Map<number, News>();
  for (const [id, fs, fa, sc, fit, verdict, xo, srcs] of s.clusters)
    news.set(id, { id, firstSeen: t(fs)!, firstAt: t(fa)!, scoredAt: t(sc), fit, verdict, xOnly: xo === 1, sourceCount: srcs });
  return {
    news,
    titles: new Map(),
    embedded: s.embedded ? new Set(s.embedded) : null,
    pairs: s.pairs,
    links: s.links ?? [],
    articleCluster: new Map(Object.entries(s.articles).map(([k, v]) => [Number(k), v])),
    tweetCluster: new Map(Object.entries(s.tweets)),
    partial: s.partiel !== false,
  };
}

/** Arêtes des groupes d'événement : quasi-doublons, liens de sens, et les paires X du jeu. */
function edgesOf(d: Data, items: JeuItem[]): [number, number][] {
  const e: [number, number][] = d.pairs.filter(([, , s]) => s >= NEAR_MIN).map(([a, b]) => [a, b]);
  e.push(...d.links);
  for (const it of items) if (it.kind === "xlink" && it.post_cluster_id) e.push([it.post_cluster_id, it.cluster_id]);
  return e;
}

/** Candidates de la règle de mots (ai/xlink-match.ts) pour chaque post étiqueté « même événement » (base en direct seulement). */
function wordCandidates(d: Data, items: JeuItem[]) {
  if (!d.titles.size) return undefined;
  const newsRows: NewsRow[] = [];
  for (const n of d.news.values()) {
    const t = d.titles.get(n.id);
    if (n.xOnly || n.sourceCount <= 0 || n.scoredAt === null || !t?.titleFr) continue;
    newsRows.push([n.id, t.title, t.titleFr, new Date(n.firstAt).toISOString(), n.sourceCount, new Date(n.scoredAt).toISOString()]);
  }
  const out = new Map<string, Set<number>>();
  for (const it of items) {
    if (it.kind !== "xlink" || it.expected !== 1 || !it.tweet_id) continue;
    const pc = d.tweetCluster.get(it.tweet_id);
    const p = pc !== undefined ? d.news.get(pc) : undefined;
    const t = pc !== undefined ? d.titles.get(pc) : undefined;
    if (!p || !t) continue;
    // Une news n'est comparée au post que tant qu'il a moins de 48 h
    const pool = newsRows.filter((n) => Date.parse(n[5]) <= p.firstAt + 48 * 3600_000 && n[0] !== pc);
    const xr: XRow = [pc!, t.title, t.titleFr ?? "", new Date(p.firstAt).toISOString(), null];
    out.set(it.tweet_id, new Set((matchPosts([xr], pool)[0]?.candidates ?? []).map((c) => c.id)));
  }
  return (tweet: string) => out.get(tweet);
}

export function measure(jeu: Jeu, d: Data, sides: Side[]): Ratio[] {
  const { side: sideOfNews } = sidesFor(d.news, edgesOf(d, jeu.items));
  const newsCluster = (it: JeuItem) => (it.article_id !== null && d.articleCluster.has(it.article_id) ? d.articleCluster.get(it.article_id) : d.news.has(it.cluster_id) ? it.cluster_id : undefined);
  const newsOf = (it: JeuItem) => {
    const id = newsCluster(it);
    return id === undefined ? undefined : d.news.get(id);
  };
  const cands = wordCandidates(d, jeu.items);
  const out: Ratio[] = [];
  for (const side of sides) {
    out.push(...agreement(jeu.items, side, newsOf));
    out.push(stability(d.pairs, d.news, sideOfNews, side));
    if (d.embedded && !d.partial) out.push(neighbourCeiling(d.pairs, d.news, d.embedded, sideOfNews, side));
    out.push(...xlinkMetrics(jeu.items, side, (t) => d.tweetCluster.get(t), newsCluster, d.news, cands));
  }
  return out;
}

/** Le jeu tel qu'en base (control_items, migration 0059) : exemples et étiquettes à jour, annotations du site comprises */
export async function loadJeuFromDb(version: string): Promise<Jeu> {
  type Row = Omit<JeuItem, "titre" | "post" | "post_cluster_id">;
  const items = await pages<Row>("lecture du jeu de contrôle", (f, t) =>
    db()
      .from("control_items")
      .select("kind, cluster_id, article_id, tweet_id, expected, side, event_group, label_source, label_at, item_at, note")
      .eq("jeu_version", version)
      .order("id")
      .range(f, t),
  );
  if (!items.length) throw new Error(`Aucun exemple « ${version} » dans control_items : migration 0059 appliquée ? (repli : --fichier controle/jeu-v1.json)`);
  return { version, construit_le: "", regles: {}, items };
}

async function record(results: Ratio[], method: string, jeuVersion: string) {
  const runId = randomUUID();
  const rows = results.map((r) => ({
    run_id: runId,
    method_version: method,
    jeu_version: jeuVersion,
    side: r.side,
    metric: r.metric,
    numerator: r.num,
    denominator: r.den,
    details: r.details ?? null,
  }));
  must(await db().from("control_results").insert(rows), "enregistrement des mesures");
  console.log(`${rows.length} mesures enregistrées dans control_results (passage ${runId}).`);
}

// ---------- Propositions à annoter ----------

type XPostRow = { tweet_id: string; article_id: number; text: string | null };

async function propose(out: string, nPairs: number, nNews: number, days: number, jeuFile: string | null) {
  const jeu = jeuFile ? (JSON.parse(readFileSync(jeuFile, "utf8")) as Jeu) : null;
  const d = await loadLive(jeu);
  const c = db();
  const since = Date.now() - days * DAY;
  const known = new Set((jeu?.items ?? []).map((i) => `${i.kind}:${i.tweet_id ?? ""}:${i.cluster_id}`));
  const known_posts = new Set((jeu?.items ?? []).map((i) => i.post_cluster_id).filter(Boolean));

  // Posts X récents : seuls (x_only) ou déjà rattachés à une news
  const recentIds = [...d.news.values()].filter((n) => n.firstSeen >= since).map((n) => n.id);
  const arts = await inChunks(recentIds, async (ch) => must(await c.from("articles").select("id,cluster_id").in("cluster_id", ch), "articles récents") as { id: number; cluster_id: number }[]);
  const artCluster = new Map(arts.map((a) => [a.id, a.cluster_id]));
  const posts = await inChunks(
    arts.map((a) => a.id),
    async (ch) => must(await c.from("x_posts").select("tweet_id,article_id,text").in("article_id", ch), "posts X récents") as XPostRow[],
  );
  const firstTweet = new Map<number, XPostRow>();
  for (const p of posts.sort((a, b) => a.tweet_id.localeCompare(b.tweet_id))) {
    const cl = artCluster.get(p.article_id)!;
    if (!firstTweet.has(cl)) firstTweet.set(cl, p);
  }

  const title = (id: number) => d.titles.get(id)?.titleFr ?? d.titles.get(id)?.title ?? "";
  type Cand = { tweet: string; post: number; news: number; why: string[]; score: number; note: string | null };
  const cands: Cand[] = [];
  const add = (cd: Cand) => {
    const key = `xlink:${cd.tweet}:${cd.news}`;
    if (known.has(key)) return;
    const prev = cands.find((x) => x.tweet === cd.tweet && x.news === cd.news);
    if (prev) {
      prev.why.push(...cd.why);
      prev.score += cd.score;
    } else cands.push(cd);
  };

  // 1. Règle de mots (même nom de modèle ou d'acteur) sur les posts seuls
  const xs: XRow[] = [];
  const newsRows: NewsRow[] = [];
  for (const n of d.news.values()) {
    const t = d.titles.get(n.id)!;
    if (n.scoredAt === null || !t.titleFr) continue;
    if (n.xOnly && n.firstSeen >= since && firstTweet.has(n.id) && !known_posts.has(n.id)) xs.push([n.id, t.title, t.titleFr, new Date(n.firstAt).toISOString(), null]);
    if (!n.xOnly && n.sourceCount > 0) newsRows.push([n.id, t.title, t.titleFr, new Date(n.firstAt).toISOString(), n.sourceCount, new Date(n.scoredAt).toISOString()]);
  }
  for (const m of matchPosts(xs, newsRows))
    m.candidates.slice(0, 2).forEach((cd, i) => add({ tweet: firstTweet.get(m.id)!.tweet_id, post: m.id, news: cd.id, why: ["mots"], score: 2 - i * 0.5, note: null }));

  // 2. Empreintes proches (similar_clusters), sur les 150 posts seuls les plus récents
  const recentPosts = xs.sort((a, b) => Date.parse(b[3]) - Date.parse(a[3])).slice(0, 150);
  for (const x of recentPosts) {
    const near = must(await c.rpc("similar_clusters", { p_cluster: x[0], p_k: 10 }), "voisines par le sens") as { cluster_id: number; similarity: number }[];
    const at = Date.parse(x[3]);
    for (const nb of near) {
      const n = d.news.get(nb.cluster_id);
      if (!n || n.xOnly || n.scoredAt === null || nb.similarity < 0.88 || n.firstAt < at - 72 * 3600_000 || n.firstAt > at + 48 * 3600_000) continue;
      add({ tweet: firstTweet.get(x[0])!.tweet_id, post: x[0], news: n.id, why: [`empreinte ${nb.similarity.toFixed(3)}`], score: (nb.similarity - 0.85) * 20, note: null });
      break;
    }
  }
  // Pièges : post hors IA (fit 0) et annonces différentes du même modèle (mots communs mais news différente)
  for (const cd of cands) {
    if (d.news.get(cd.post)?.fit === 0) cd.note = "hors_ia";
    else if (cd.why.includes("mots") && !cd.why.some((w) => w.startsWith("empreinte"))) cd.note = "meme_nom_a_verifier";
  }
  // 3. Posts déjà rattachés (pour la précision) : la paire post / news qui le contient
  const linked = [...firstTweet.entries()].filter(([cl]) => !d.news.get(cl)?.xOnly);
  for (const [cl, p] of linked.slice(0, Math.ceil(nPairs / 6))) add({ tweet: p.tweet_id, post: cl, news: cl, why: ["deja_rattache"], score: 1, note: "deja_rattache" });

  // Choix varié : un tiers de pièges au moins, une paire par post
  const seenPost = new Set<number>();
  const pick: Cand[] = [];
  const byKind = (pred: (cd: Cand) => boolean, max: number) => {
    for (const cd of cands.filter(pred).sort((a, b) => b.score - a.score)) {
      if (pick.length >= nPairs || max <= 0) return;
      if (seenPost.has(cd.post)) continue;
      seenPost.add(cd.post);
      pick.push(cd);
      max--;
    }
  };
  byKind((cd) => cd.note === "deja_rattache", Math.ceil(nPairs / 6));
  byKind((cd) => cd.note === "hors_ia", Math.ceil(nPairs / 8));
  byKind((cd) => cd.note === "meme_nom_a_verifier", Math.ceil(nPairs / 4));
  byKind(() => true, nPairs);

  // News intermédiaires (notes 1 à 2) variées par thème et par note IA, jamais votées
  const pool = [...d.news.values()].filter((n) => !n.xOnly && n.firstSeen >= since && n.fit !== null && n.fit >= 1 && n.fit <= 2 && n.verdict === null && !known.has(`notation::${n.id}`));
  const buckets = new Map<string, News[]>();
  for (const n of pool) {
    const k = `${d.titles.get(n.id)?.category ?? "aucun"}|${n.fit}`;
    (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(n);
  }
  const newsPick: News[] = [];
  const lists = [...buckets.values()].map((l) => l.sort((a, b) => (a.id * 2654435761) % 1000 - (b.id * 2654435761) % 1000));
  while (newsPick.length < nNews && lists.some((l) => l.length)) for (const l of lists) if (l.length && newsPick.length < nNews) newsPick.push(l.shift()!);

  const edges = edgesOf(d, jeu?.items ?? []);
  for (const cd of pick) edges.push([cd.post, cd.news]);
  const { side, group } = sidesFor(d.news, edges);
  const groupStart = (id: number) => {
    let s = Infinity;
    const g = group(id);
    for (const n of d.news.values()) if (group(n.id) === g) s = Math.min(s, n.firstSeen);
    return new Date(s).toISOString();
  };
  const items: JeuItem[] = [
    ...pick.map((cd) => ({
      kind: "xlink" as const,
      cluster_id: cd.news,
      article_id: null,
      tweet_id: cd.tweet,
      post_cluster_id: cd.post,
      expected: null,
      side: side(cd.news),
      event_group: `g${group(cd.news)}`,
      label_source: null,
      label_at: null,
      item_at: groupStart(cd.news),
      note: [cd.note, ...cd.why].filter(Boolean).join(" ; "),
      titre: title(cd.news).slice(0, 100),
      post: title(cd.post).slice(0, 100),
    })),
    ...newsPick.map((n) => ({
      kind: "notation" as const,
      cluster_id: n.id,
      article_id: null,
      expected: null,
      side: side(n.id),
      event_group: `g${group(n.id)}`,
      label_source: null,
      label_at: null,
      item_at: groupStart(n.id),
      note: `fit IA ${n.fit}, ${d.titles.get(n.id)?.category ?? "sans thème"}`,
      titre: title(n.id).slice(0, 100),
    })),
  ];
  writeFileSync(out, JSON.stringify({ propose_le: new Date().toISOString(), items }, null, 2) + "\n");
  console.log(`${pick.length} paires post X / news et ${newsPick.length} news à étiqueter → ${out}`);
  console.log("article_id est à compléter (premier article de la news) avant de verser une étiquette au jeu.");
}

// ---------- Notation par événement : comparaison ancien rang / rang miroir ----------

/**
 * Mesures de l'étape 1 de la notation par événement, à l'instant d'une photo du classement (par défaut celle du
 * dernier rang miroir publié). Lecture seule ; --enregistrer écrit les mesures dans control_results.
 */
async function compare(instant: string | undefined, days: number): Promise<Ratio[]> {
  const c = db();
  let at = instant;
  if (!at) {
    const meta = must(await c.from("event_rank_meta").select("computed_at").limit(1), "dernier rang miroir (migration 0060 appliquée ?)") as { computed_at: string }[];
    at = meta[0]?.computed_at;
  }
  if (!at) {
    const last = must(await c.from("rank_snapshots").select("at").order("at", { ascending: false }).limit(1), "dernière photo du classement") as { at: string }[];
    at = last[0]?.at;
  }
  if (!at) throw new Error("Aucune photo du classement (rank_snapshots) : rien à comparer.");
  const snap = must(await c.from("rank_snapshots").select("cluster_id, rank").eq("at", at).order("rank"), "photo du classement") as { cluster_id: number; rank: number }[];
  const mirror = must(
    await c.rpc("event_rank_preview", { p_at: at }).order("rank").range(0, 49),
    "rang miroir",
  ) as { event_id: number; rank: number }[];

  // État des news et des événements
  const d = await loadLive(null);
  const eventOf = new Map<number, number>();
  for (const r of await pages<{ id: number; event_id: number }>("news et événements", (f, t) =>
    c.from("clusters").select("id, event_id").not("event_id", "is", null).order("id").range(f, t),
  ))
    eventOf.set(r.id, r.event_id);
  const events = new Map<number, { fit: number | null; conflict: boolean }>();
  for (const e of await pages<{ id: number; fit: number | null; profile_conflict: boolean }>("événements", (f, t) =>
    c.from("events").select("id, fit, profile_conflict").order("id").range(f, t),
  ))
    events.set(e.id, { fit: e.fit, conflict: e.profile_conflict });

  const out: Ratio[] = [];
  const global = { portee: "globale", instant: at };
  const old = collapseToEvents(snap.map((s) => s.cluster_id), (id) => eventOf.get(id));
  const now = mirror.map((m) => m.event_id);
  out.push({ metric: "evt_recouvrement_top20", side: "test", ...topOverlap(old, now, 20), details: { ...global, ancien_news: snap.length, ancien_evenements: old.length } });
  out.push({ metric: "evt_recouvrement_top50", side: "test", ...topOverlap(old, now, 50), details: global });

  // Désaccords de note entre quasi-doublons : avant (fit de chaque news), après (F de l'événement de chaque news)
  const after = new Map<number, News>();
  for (const n of d.news.values()) {
    const e = eventOf.get(n.id);
    const f = e !== undefined ? events.get(e)?.fit : undefined;
    after.set(n.id, { ...n, fit: f === undefined || f === null ? n.fit : Math.round(f * 3) });
  }
  const { side: sideOfNews } = sidesFor(d.news, edgesOf(d, []));
  for (const side of ["reglage", "test"] as Side[]) {
    const before = stability(d.pairs, d.news, sideOfNews, side);
    const aft = stability(d.pairs, after, sideOfNews, side);
    out.push({ ...before, metric: "evt_desaccord_quasi_doublons_avant" });
    out.push({ ...aft, metric: "evt_desaccord_quasi_doublons_apres" });
  }

  // Fusions, paires ambiguës, profils en conflit
  const size = new Map<number, number>();
  for (const e of eventOf.values()) size.set(e, (size.get(e) ?? 0) + 1);
  const multi = [...size.entries()].filter(([, n]) => n >= 2);
  out.push({
    metric: "evt_news_fusionnees",
    side: "test",
    num: multi.reduce((s, [, n]) => s + n, 0),
    den: eventOf.size,
    details: { ...global, evenements: size.size, evenements_a_plusieurs_news: multi.length },
  });
  const summary = await pairSummary(days, 0);
  const { count: ambCount, error: ambError } = await c.from("event_candidates").select("a", { count: "exact", head: true }).is("decided", null);
  if (ambError) throw new Error(`paires ambiguës : ${ambError.message}`);
  out.push({
    metric: "evt_paires_ambigues",
    side: "test",
    num: summary.decisions.ambigu ?? 0,
    den: summary.paires,
    details: { ...global, jours: days, decisions: summary.decisions, motifs: summary.motifs, en_attente_en_base: ambCount ?? null },
  });
  const { count: frozen, error: frozenError } = await c.from("events").select("id", { count: "exact", head: true }).not("frozen_at", "is", null);
  if (frozenError) throw new Error(`événements gelés : ${frozenError.message}`);
  out.push({ metric: "evt_evenements_geles", side: "test", num: frozen ?? 0, den: multi.length, details: global });
  out.push({ metric: "evt_profils_en_conflit", side: "test", num: multi.filter(([e]) => events.get(e)?.conflict).length, den: multi.length, details: global });
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    if (i < 0) return undefined;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const has = (name: string) => {
    const i = args.indexOf(name);
    if (i >= 0) args.splice(i, 1);
    return i >= 0;
  };
  const mode = args.shift();
  if (mode === "proposer") {
    const nPairs = Number(flag("--paires") ?? 40);
    const nNews = Number(flag("--news") ?? 20);
    const days = Number(flag("--jours") ?? 4);
    const jeu = flag("--jeu") ?? "controle/jeu-v1.json";
    return propose(args[0] ?? "controle/candidats.json", nPairs, nNews, days, jeu);
  }
  if (mode === "mesurer") {
    const snapshot = flag("--instantane");
    const coteArg = flag("--cote") ?? "test";
    const method = flag("--methode") ?? `etat-${new Date().toISOString().slice(0, 10)}`;
    const version = flag("--version") ?? "jeu-v1";
    const save = has("--enregistrer");
    // Ancien usage (fichier en premier argument) accepté comme --fichier
    const fichier = flag("--fichier") ?? args[0];
    const withKey = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (!fichier && !withKey) throw new Error("Sans SUPABASE_URL ni SUPABASE_SERVICE_ROLE_KEY, donner le jeu hors ligne : --fichier controle/jeu-v1.json");
    const jeu = fichier ? (JSON.parse(readFileSync(fichier, "utf8")) as Jeu) : await loadJeuFromDb(version);
    const labelled = jeu.items.filter((i) => i.expected !== null).length;
    const sides: Side[] = coteArg === "tous" ? ["reglage", "test"] : coteArg === "reglage" ? ["reglage"] : ["test"];
    const d = snapshot ? loadSnapshot(snapshot) : await loadLive(jeu);
    const results = measure(jeu, d, sides);
    console.log(
      `Jeu ${jeu.version} (${jeu.items.length} exemples dont ${labelled} étiquetés, lu ${fichier ? `dans ${fichier}, sans les annotations du site` : "en base"}), méthode « ${method} »${snapshot ? `, instantané ${snapshot}` : ""}`,
    );
    for (const r of results) console.log(show(r) + (r.details ? `  ${JSON.stringify(r.details)}` : ""));
    if (d.partial) console.log("Instantané partiel : plafond de pré-tri non calculé.");
    if (save) {
      if (snapshot) throw new Error("--enregistrer n'est possible que sur la base en direct, pas sur un instantané.");
      await record(results, method, jeu.version);
    } else console.log("Rien n'est écrit en base (ajouter --enregistrer pour garder ces mesures dans control_results).");
    return;
  }
  if (mode === "comparer") {
    const instant = flag("--instant");
    const days = Number(flag("--jours") ?? 30);
    const method = flag("--methode") ?? "evenements-R-v1";
    const save = has("--enregistrer");
    const results = await compare(instant, days);
    console.log(`Notation par événement, méthode « ${method} » (portée globale : rang et fusions ; par côté : désaccords de note)`);
    for (const r of results) console.log(show(r) + (r.details ? `  ${JSON.stringify(r.details)}` : ""));
    if (save) await record(results, method, flag("--version") ?? "jeu-v1");
    else console.log("Rien n'est écrit en base (ajouter --enregistrer pour garder ces mesures dans control_results).");
    return;
  }
  throw new Error("Usage : npm run controle -- mesurer|proposer|comparer … (voir l'en-tête de scripts/controle.ts)");
}

if (isMain(import.meta.url))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
