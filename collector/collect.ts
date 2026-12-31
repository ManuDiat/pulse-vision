// Collecte horaire : lit toutes les sources actives, dédoublonne, regroupe
// les articles qui parlent de la même news et calcule la popularité.
// Lancement : npm run collect   (variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY)
import { db, isDbTimeout, must, onceMoreOnTimeout, singleRetry } from "./lib/db";
import { fetchSource, type FetchOutcome, type RawItem, type SourceWithCache } from "./lib/fetchers";
import { looksLikeAI, normalizeTitle, normalizeUrl, similarity, titleTokens } from "./lib/text";
import { articleText, htmlToText, linkHosts, storable } from "./lib/fulltext";
import { interactions, xAccountsReport, xFollowedNow, xHomeReport, xReadsPaused, xScore, xThreadParts } from "./lib/x";
import { isShortener, matchableLinks, resolveLinks, shortLinkStats } from "./lib/shortlinks";

const supabase = db();
/** COLLECT_KIND=x : seulement les comptes X (job à part, plus lent à cause des délais entre requêtes) */
const ONLY_X = process.env.COLLECT_KIND === "x";
const CLUSTER_WINDOW_DAYS = 4;
const SIMILARITY_THRESHOLD = 0.55;
const MIN_TOKENS_FOR_FUZZY = 4;
const RETENTION_DAYS = 90;
const BATCH_SIZE = 100;

type IndexedArticle = { cluster_id: number; tokens: Set<string> };

/** Titres des articles récents, pour regrouper par similarité. */
async function loadRecentIndex(): Promise<IndexedArticle[]> {
  const since = new Date(Date.now() - CLUSTER_WINDOW_DAYS * 86400_000).toISOString();
  const out: IndexedArticle[] = [];
  // Point de départ : le plus petit id de la fenêtre, trouvé par l'index sur first_seen_at. Sans lui, la base
  // parcourait la clé primaire depuis le tout premier article (des dizaines de milliers de lignes écartées) et
  // dépassait son délai quand elle était chargée (collecte X en erreur le 12/12). Pages par id (pas de décalage).
  const first = must(
    await supabase.from("articles").select("id").gte("first_seen_at", since).order("first_seen_at").limit(1),
    "lecture des articles récents (début de fenêtre)",
  );
  if (!first.length) return out;
  let lastId = first[0].id - 1;
  const sinceMs = Date.parse(since);
  const read = singleRetry();
  for (;;) {
    // Pas de filtre de date dans la requête : avec lui, la base relisait et triait les ~7 000 articles de la fenêtre à
    // chaque page (plus de 8 s quand elle est chargée, collecte X en erreur le 31/12). La date est vérifiée ici.
    const data = must(
      await read(
        () =>
          supabase
            .from("articles")
            .select("id, cluster_id, title_norm, first_seen_at")
            .gt("id", lastId)
            .eq("fuzzy", true)
            .order("id")
            .limit(1000),
        "lecture des articles récents",
      ),
      "lecture des articles récents",
    );
    if (data.length) lastId = data[data.length - 1].id;
    for (const a of data) {
      if (Date.parse(a.first_seen_at) < sinceMs) continue;
      const tokens = titleTokens(a.title_norm);
      if (tokens.size >= MIN_TOKENS_FOR_FUZZY) out.push({ cluster_id: a.cluster_id, tokens });
    }
    if (data.length < 1000) break;
  }
  return out;
}

function findCluster(index: IndexedArticle[], tokens: Set<string>): number | null {
  if (tokens.size < MIN_TOKENS_FOR_FUZZY) return null;
  let best: { id: number; score: number } | null = null;
  for (const a of index) {
    const s = similarity(tokens, a.tokens);
    if (s >= SIMILARITY_THRESHOLD && (!best || s > best.score)) best = { id: a.cluster_id, score: s };
  }
  return best?.id ?? null;
}

async function knownNorms(norms: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < norms.length; i += 100) {
    const data = must(
      await supabase.from("articles").select("url_norm").in("url_norm", norms.slice(i, i + 100)),
      "recherche des URLs connues",
    );
    for (const a of data) found.add(a.url_norm);
  }
  return found;
}

/** Contenu complet donné par les flux pendant cette collecte, par url_norm */
const feedHtml = new Map<string, string>();

// Texte complet : au plus TEXT_LIMIT articles par collecte, dans un temps borné, les plus récents d'abord.
// Les articles non traités le seront à la collecte suivante (jusqu'à 72 h après leur détection).
const TEXT_LIMIT = 150;
const TEXT_BUDGET_MS = 3 * 60_000;
/** Si la collecte a déjà pris ce temps, on remet le texte complet à la suivante (job limité à 10 min) */
const TEXT_SKIP_AFTER_MS = 5 * 60_000;
const TEXT_CONCURRENCY = 6;

async function fillTexts(startedAt: number): Promise<Record<string, number>> {
  if (Date.now() - startedAt > TEXT_SKIP_AFTER_MS) return { reporte: 1 };
  // Jamais tentés, ou en erreur depuis plus d'une heure (une seule nouvelle tentative)
  const todo = must(
    await supabase
      .from("articles")
      .select("id, url, url_norm, content_attempts")
      .or(`content_status.is.null,and(content_status.eq.erreur,content_attempts.lt.2,content_at.lt.${new Date(Date.now() - 3600_000).toISOString()})`)
      .gt("first_seen_at", new Date(Date.now() - 72 * 3600_000).toISOString())
      .order("first_seen_at", { ascending: false })
      .limit(TEXT_LIMIT),
    "articles sans texte",
  ) as { id: number; url: string; url_norm: string; content_attempts: number }[];
  const stats: Record<string, number> = { ok: 0, flux: 0, page: 0, vide: 0, erreur: 0, ignore: 0, restant: 0 };
  const deadline = Date.now() + TEXT_BUDGET_MS;
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      if (Date.now() > deadline) {
        stats.restant = todo.length - next;
        return;
      }
      const a = todo[next++];
      try {
        const html = feedHtml.get(a.url_norm);
        const r = await articleText(a.url, html ? htmlToText(html) : null, html ? linkHosts(html, a.url) : []);
        // Sites cités par l'article (noms de site seulement), pour les vues « pièces à l'appui » et « sources à recruter » ;
        // une liste vide dit « texte lu, aucun lien », null « pas mesuré »
        const base = { content_at: new Date().toISOString(), content_attempts: a.content_attempts + 1, ...(r.status === "ok" || r.hosts?.length ? { link_hosts: r.hosts ?? [] } : {}) };
        const patch =
          r.status === "ok"
            ? { ...base, content: r.text, content_source: r.source, content_status: "ok" }
            : { ...base, content_status: r.status };
        const { error } = await supabase.from("articles").update(patch).eq("id", a.id);
        if (error) throw new Error(error.message);
        stats[r.status]++;
        if (r.status === "ok") stats[r.source]++;
      } catch (e) {
        // Un article qui échoue n'arrête pas les autres
        stats.erreur++;
        console.warn(`Texte de l'article ${a.id} : ${e instanceof Error ? e.message : e}`);
      }
    }
  };
  await Promise.all(Array.from({ length: TEXT_CONCURRENCY }, worker));
  return stats;
}

/** Cluster des articles déjà connus pour ces liens, par url_norm */
async function clustersOfLinks(links: string[]): Promise<Map<string, number>> {
  const norms = [...new Set(links.map(normalizeUrl))];
  const out = new Map<string, number>();
  for (let i = 0; i < norms.length; i += 100) {
    const data = must(
      await supabase.from("articles").select("url_norm, cluster_id").in("url_norm", norms.slice(i, i + 100)),
      "liens cités par les posts X",
    );
    for (const a of data) out.set(a.url_norm, a.cluster_id);
  }
  return out;
}

/** Habitude de chaque compte X : médiane des interactions de ses posts de 1 à 30 jours (au moins 3 posts) */
async function loadXBaselines(sourceIds: number[]): Promise<Map<number, number>> {
  const by = new Map<number, number[]>();
  const now = Date.now();
  const wanted = new Set(sourceIds);
  const read = singleRetry();
  type Row = { tweet_id: string; source_id: number; posted_at: string | null; likes: number; reposts: number; quotes: number; replies: number };
  // Pages par tweet_id, dans l'ordre de la clé : avec un décalage, la base relisait et triait toute la table à chaque
  // page (délai dépassé le 31/12). Comptes et dates sont vérifiés ici.
  for (let last = ""; ; ) {
    const data = must(
      await read(
        () =>
          supabase
            .from("x_posts")
            .select("tweet_id, source_id, posted_at, likes, reposts, quotes, replies")
            .gt("tweet_id", last)
            .order("tweet_id")
            .limit(1000),
        "habitudes des comptes X",
      ),
      "habitudes des comptes X",
    ) as Row[];
    for (const r of data) {
      const at = r.posted_at ? Date.parse(r.posted_at) : NaN;
      if (!wanted.has(r.source_id) || !(at > now - 30 * 86400_000 && at < now - 86400_000)) continue;
      const list = by.get(r.source_id) ?? [];
      list.push(interactions(r));
      by.set(r.source_id, list);
    }
    if (data.length < 1000) break;
    last = data[data.length - 1].tweet_id;
  }
  const out = new Map<number, number>();
  for (const [id, list] of by) {
    if (list.length < 3) continue;
    list.sort((a, b) => a - b);
    const m = list.length >> 1;
    out.set(id, list.length % 2 ? list[m] : (list[m - 1] + list[m]) / 2);
  }
  return out;
}

/** Colonne quoted_links (migration 0058) absente : la collecte continue sans elle plutôt que d'échouer */
let quotedColumn = true;
async function upsertXPosts(rows: Record<string, unknown>[]) {
  const send = (rs: Record<string, unknown>[]) => supabase.from("x_posts").upsert(rs, { onConflict: "tweet_id" });
  if (quotedColumn) {
    const res = await send(rows);
    if (!res.error || !/quoted_links/.test(res.error.message)) return void must(res, "compteurs des posts X");
    quotedColumn = false;
    console.warn("x_posts.quoted_links absente (migration 0058 pas encore passée) : liens des posts cités non gardés");
  }
  must(await send(rows.map(({ quoted_links: _q, ...r }) => r)), "compteurs des posts X");
}

/** Après l'enregistrement : compteurs dans x_posts, texte du post comme texte complet de l'article */
async function saveXPosts(src: SourceWithCache, items: RawItem[]) {
  const byId = new Map<string, RawItem>();
  for (const it of items) if (it.x) byId.set(it.x.id, it); // un même post en double ferait échouer tout l'envoi
  const posts = [...byId.values()];
  if (!posts.length) return;
  const norms = posts.map((it) => normalizeUrl(it.url));
  const arts = new Map<string, { id: number; content_status: string | null }>();
  for (let i = 0; i < norms.length; i += 100) {
    const data = must(
      await supabase.from("articles").select("id, url_norm, content_status").in("url_norm", norms.slice(i, i + 100)),
      "articles des posts X",
    );
    for (const a of data) arts.set(a.url_norm, a);
  }
  const now = new Date().toISOString();
  const rows = posts.map((it) => {
    const p = it.x!;
    const row = {
      tweet_id: p.id,
      source_id: src.id,
      article_id: arts.get(normalizeUrl(it.url))?.id ?? null,
      posted_at: p.posted_at,
      views: p.views,
      likes: p.likes,
      reposts: p.reposts,
      quotes: p.quotes,
      replies: p.replies,
      bookmarks: p.bookmarks,
      links: p.links.slice(0, 10),
      quoted_links: p.quoted_links.slice(0, 10),
      text: p.text ? p.text.slice(0, 4000) : null,
      conversation_id: p.conversation_id ?? null,
      score: it.points ?? 0,
      method: p.method,
      updated_at: now,
    };
    return row;
  });
  // Lecture sans compteur de vues : on n'écrase pas le dernier chiffre connu
  const withViews = rows.filter((r) => r.views != null);
  const noViews = rows.filter((r) => r.views == null).map(({ views: _v, ...r }) => r);
  if (withViews.length) await upsertXPosts(withViews);
  if (noViews.length) await upsertXPosts(noViews);
  try {
    await saveXSnapshots(withViews);
  } catch (e) {
    console.warn(`Relevés des posts X : ${e instanceof Error ? e.message : e}`);
  }
  for (const it of posts) {
    const a = arts.get(normalizeUrl(it.url));
    if (!a || (a.content_status && a.content_status !== "vide") || !it.x!.text) continue;
    const { error } = await supabase
      .from("articles")
      .update({ content: storable(it.x!.text), content_source: "flux", content_status: "ok", content_at: now })
      .eq("id", a.id);
    if (error) console.warn(`Texte du post X ${it.x!.id} : ${error.message}`);
  }
}

/** Âges fixes des relevés de vues (heures) : chaque relevé remplace le précédent du même âge, le dernier fait avant cet âge reste */
const SNAPSHOT_AGES = [1, 3, 6, 12, 24, 48, 72];
type XRow = { tweet_id: string; posted_at: string; views?: number | null; likes: number; reposts: number; quotes: number; replies: number };
/** Relevés à âge fixe (vues à âge égal) : non bloquant */
async function saveXSnapshots(rows: XRow[]) {
  const now = Date.now();
  const snaps = rows.flatMap((r) => {
    const ageMs = now - Date.parse(r.posted_at);
    const age = SNAPSHOT_AGES.find((h) => ageMs <= h * 3600_000);
    if (!Number.isFinite(ageMs) || ageMs < 0 || age == null || r.views == null) return [];
    const ageMin = Math.floor(ageMs / 60_000);
    return [{ tweet_id: r.tweet_id, age_h: age, age_min: ageMin, views: r.views, likes: r.likes, reposts: r.reposts, quotes: r.quotes, replies: r.replies, at: new Date(now).toISOString() }];
  });
  if (!snaps.length) return;
  const { error } = await supabase.from("x_post_snapshots").upsert(snaps, { onConflict: "tweet_id,age_h" });
  if (error) console.warn(`Relevés des posts X : ${error.message}`);
}

/** Suites de fil vues dans les pages déjà lues (aucune requête de plus vers X) : non bloquant */
async function saveXThreadParts(sourceByHandle: Map<string, number>) {
  const now = new Date().toISOString();
  const rows = xThreadParts()
    .map((p) => ({ p, source_id: sourceByHandle.get(p.handle.toLowerCase()) }))
    .filter((x): x is { p: ReturnType<typeof xThreadParts>[number]; source_id: number } => x.source_id != null)
    .map(({ p, source_id }) => ({
      tweet_id: p.id,
      conversation_id: p.conversation_id,
      parent_id: p.parent_id,
      source_id,
      posted_at: p.posted_at,
      text: p.text.slice(0, 4000) || null,
      views: p.views,
      likes: p.likes,
      updated_at: now,
    }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from("x_thread_parts").upsert(rows.slice(i, i + 200), { onConflict: "tweet_id" });
    if (error) return console.warn(`Suites de fil X : ${error.message}`);
  }
  if (rows.length) console.log(`Suites de fil X gardées : ${rows.length}`);
}

/**
 * Rattache après coup un post X à la news qu'il cite, quand cette news a été enregistrée après le post.
 * Seuls les posts encore « seuls » (news faite uniquement de posts X) sont déplacés.
 * Renvoie les news touchées (ancienne et nouvelle), à recalculer.
 */
async function reattachXPosts(): Promise<number[]> {
  const since = new Date(Date.now() - 72 * 3600_000).toISOString();
  type Row = { tweet_id: string; links: string[]; quoted_links?: string[]; article_id: number; articles: { id: number; cluster_id: number } };
  // Posts X seuls des 72 dernières heures (une centaine) ; ceux sans lien sont écartés juste après
  const query = (cols: string) =>
    supabase
      .from("x_posts")
      .select(`tweet_id, ${cols}, article_id, articles!inner(id, cluster_id, clusters!inner(x_only))`)
      .gt("posted_at", since)
      .not("article_id", "is", null)
      .eq("articles.clusters.x_only", true)
      .limit(3000);
  // Liens du post et du post cité (colonne quoted_links de la migration 0058 ; sans elle, liens du post seuls)
  let res = await query("links, quoted_links");
  if (res.error && /quoted_links/.test(res.error.message)) res = await query("links");
  const posts = (must(res, "posts X à rattacher") as unknown as Row[]).filter((p) => p.links?.length || p.quoted_links?.length);
  if (!posts.length) return [];
  // Liens courts gardés tels quels à la collecte (résolution échouée, ou posts d'avant la résolution) :
  // résolus maintenant (cache du passage) et réécrits dans x_posts pour ne plus les redemander
  for (const p of posts) {
    for (const key of ["links", "quoted_links"] as const) {
      const before = p[key];
      if (!before?.length || !before.some(isShortener)) continue;
      const after = await resolveLinks(before);
      if (after.join("\n") === before.join("\n")) continue;
      p[key] = after;
      const { error } = await supabase.from("x_posts").update({ [key]: after }).eq("tweet_id", p.tweet_id);
      if (error) console.warn(`Liens résolus du post X ${p.tweet_id} non gardés : ${error.message}`);
    }
  }
  const linksOf = (p: Row) => matchableLinks([...p.links, ...(p.quoted_links ?? [])]);
  const target = await clustersOfLinks(posts.flatMap(linksOf));
  const touched = new Set<number>();
  for (const p of posts) {
    const dest = linksOf(p).map((l) => target.get(normalizeUrl(l))).find((c) => c != null && c !== p.articles.cluster_id);
    if (dest == null) continue;
    const { error } = await supabase.from("articles").update({ cluster_id: dest }).eq("id", p.article_id).eq("cluster_id", p.articles.cluster_id);
    if (error) {
      console.warn(`Post X ${p.tweet_id} non rattaché : ${error.message}`);
      continue;
    }
    touched.add(p.articles.cluster_id);
    touched.add(dest);
  }
  if (touched.size) console.log(`Posts X rattachés après coup : ${touched.size / 2} environ`);
  return [...touched];
}

type SourceResult = { status: "ok" | "not_modified"; fetched: number; added: number; aiFiltered: number; known: number };

async function processSource(
  src: SourceWithCache,
  outcome: FetchOutcome,
  index: IndexedArticle[],
  touched: Set<number>,
): Promise<SourceResult> {
  if (outcome.notModified) return { status: "not_modified", fetched: 0, added: 0, aiFiltered: 0, known: 0 };

  let items: RawItem[] = outcome.items;
  if (src.needs_ai_filter) items = items.filter((it) => looksLikeAI(`${it.title} ${it.excerpt ?? ""}`));
  const aiFiltered = outcome.items.length - items.length;

  // Dédoublonnage dans le lot lui-même
  const byNorm = new Map<string, RawItem>();
  for (const it of items) byNorm.set(normalizeUrl(it.url), it);
  const known = await knownNorms([...byNorm.keys()]);
  for (const [norm, it] of byNorm) if (it.content_html) feedHtml.set(norm, it.content_html);
  // Posts X : rattachés à la news dont ils partagent le lien, si elle est déjà connue
  // (liens du post d'abord, puis ceux du post cité ; jamais une page d'accueil ni un lien court non résolu)
  const xLinks = (it: RawItem) => matchableLinks([...(it.x?.links ?? []), ...(it.x?.quoted_links ?? [])]);
  const linkCluster = await clustersOfLinks([...byNorm.values()].flatMap(xLinks));

  // On propose un cluster existant aux nouveaux articles dont le titre est très proche.
  // Si un titre ressemble à un article du même lot pas encore enregistré, on enregistre
  // d'abord ce qui précède : l'index contient alors son cluster et les deux fusionnent.
  type Pending = { row: Record<string, unknown> & { url_norm: string; cluster_id: number | null }; tokens: Set<string>; fuzzy: boolean };
  let pending: Pending[] = [];
  let added = 0;

  const flush = async () => {
    if (!pending.length) return;
    const chunk = pending;
    pending = [];
    const res = must(
      await supabase.rpc("ingest_batch", { p_source_id: src.id, p_items: chunk.map((c) => c.row) }),
      `enregistrement des articles de ${src.name}`,
    ) as { added: { url_norm: string; cluster_id: number }[]; clusters: number[] };

    for (const id of res.clusters) touched.add(id);
    const byNormChunk = new Map(chunk.map((c) => [c.row.url_norm, c]));
    for (const a of res.added) {
      const c = byNormChunk.get(a.url_norm);
      if (c?.fuzzy && c.tokens.size >= MIN_TOKENS_FOR_FUZZY) index.push({ cluster_id: a.cluster_id, tokens: c.tokens });
    }
    added += res.added.length;
  };

  for (const [urlNorm, it] of byNorm) {
    const titleNorm = normalizeTitle(it.title);
    const fuzzy = it.fuzzy !== false;
    const tokens = titleTokens(titleNorm);
    const isNew = !known.has(urlNorm) && fuzzy && tokens.size >= MIN_TOKENS_FOR_FUZZY;
    if (isNew && pending.some((p) => p.fuzzy && !known.has(p.row.url_norm) && similarity(tokens, p.tokens) >= SIMILARITY_THRESHOLD)) {
      await flush();
    }
    pending.push({
      row: {
        url: it.url,
        url_norm: urlNorm,
        title: it.title,
        title_norm: titleNorm,
        fuzzy,
        excerpt: it.excerpt ?? null,
        author: it.author ?? null,
        published_at: it.published_at ?? null,
        origin_host: it.origin_host ?? null,
        origin_name: it.origin_name ?? null,
        points: it.points ?? 0,
        comments: it.comments ?? 0,
        discussion_url: it.discussion_url ?? null,
        authors: it.authors?.length ? it.authors : null,
        cluster_id: known.has(urlNorm)
          ? null
          : (xLinks(it).map((l) => linkCluster.get(normalizeUrl(l))).find((c) => c != null) ?? (isNew ? findCluster(index, tokens) : null)),
      },
      tokens,
      fuzzy,
    });
    if (pending.length >= BATCH_SIZE) await flush();
  }
  await flush();

  // Cache HTTP pour la prochaine requête conditionnelle
  if (outcome.etag !== undefined || outcome.lastModified !== undefined) {
    must(
      await supabase
        .from("sources")
        .update({ etag: outcome.etag ?? null, last_modified: outcome.lastModified ?? null })
        .eq("id", src.id),
      "mise à jour du cache HTTP",
    );
  }
  return { status: "ok", fetched: items.length, added, aiFiltered, known: known.size };
}

/**
 * Compteurs d'un passage pour une source. Trou possible : l'article daté le plus ancien du flux est plus récent
 * que le passage précédent (fait il y a moins de 3 h), donc des articles publiés entre-temps ont pu sortir du flux.
 */
function dayRow(sourceId: number, r: SourceResult, outcome: FetchOutcome, prevAt: string | null): Record<string, number> {
  const st = outcome.stats;
  const row: Record<string, number> = { source_id: sourceId, passes: 1 };
  if (r.status === "not_modified") return { ...row, not_modified: 1 };
  Object.assign(row, { raw: st?.raw ?? r.fetched, too_old: st?.too_old ?? 0, over_max: st?.over_max ?? 0, ai_filtered: r.aiFiltered, known: r.known, added: r.added });
  const prev = prevAt ? Date.parse(prevAt) : NaN;
  const oldest = st?.oldest ? Date.parse(st.oldest) : NaN;
  if (Number.isFinite(prev) && Number.isFinite(oldest) && Date.now() - prev < 3 * 3600_000 && oldest > prev) {
    row.gap_passes = 1;
    row.gap_min = Math.round((oldest - prev) / 60_000);
  }
  return row;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function main() {
  const started = new Date().toISOString();
  const startedAt = Date.now();
  const touched = new Set<number>();
  const report: Record<string, string> = {};
  /** Étapes de fin en échec : message par étape ; la collecte continue et finit en « partial » */
  const stepErrors: Record<string, string> = {};
  let failures = 0;
  let sourceCount = 0;
  let pruned: unknown = 0;
  let texts: Record<string, number> | string = {};
  let fatal: unknown = null;
  let hasFatal = false;
  /** Comptes X non lus faute de temps (reportés au passage suivant) : notés dans le journal */
  let timeSkipped = 0;
  /** Une étape de fin : une erreur est notée, sans couper les étapes suivantes */
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      const msg = errText(e);
      stepErrors[name] = msg.slice(0, 500);
      console.warn(`${name} : ${msg}`);
    }
  };

  try {
    const query = supabase.from("sources").select("*").eq("active", true);
    const sources = must(
      await (ONLY_X
        ? query.eq("kind", "x").order("last_fetched_at", { ascending: true, nullsFirst: true }) // les moins récemment lus d'abord
        : query.neq("kind", "x").order("id")),
      "lecture des sources",
    ) as SourceWithCache[];
    sourceCount = sources.length;
    const baselines = ONLY_X && sources.length ? await loadXBaselines(sources.map((s) => s.id)) : new Map<number, number>();

    // Photo du classement (top 50 du Briefing), juste après la notation de la fin d'heure : non bloquant
    if (!ONLY_X) {
      try {
        // Import à la demande : le job X ne récupère pas src/lib, il ne doit pas en dépendre
        const { snapshotRanks } = await import("./lib/ranks");
        console.log(`Photo du classement : ${await snapshotRanks(supabase)}`);
      } catch (e) {
        console.warn(`Photo du classement non prise : ${errText(e)}`);
      }
    }
    const index = await loadRecentIndex();
    /** Compteurs du jour par flux (trous de collecte), envoyés en une fois à la fin */
    const days: Record<string, number>[] = [];

    // Téléchargement en parallèle (cadence respectée par domaine), enregistrement ensuite
    // source par source, pour éviter les doublons de clusters entre sources.
    const fetches = new Map<number, Promise<FetchOutcome>>();
    const CONCURRENCY = 8;
    let next = 0;
    // Comptes X : au-delà de 25 min, on ne lance plus de nouvelle lecture, pour que la collecte et ses étapes
    // de fin tiennent sous la limite de 40 min du job ; les comptes restants passent en tête au tour suivant
    const X_READ_BUDGET_MS = 25 * 60_000;
    const skipped = new Set<number>();
    // Boucle (et non récursion) : une longue série de comptes reportés ne peut pas épuiser la pile
    const startOne = (): void => {
      while (next < sources.length) {
      const src = sources[next++];
      // Compte X en pause (limite de X atteinte, jeton refusé) : on ne demande plus rien à X pendant ce passage
      // En pause ou au-delà de 25 min, les comptes suivis passent quand même : leurs posts viennent du fil Abonnements déjà lu, sans requête à X
      const followedNow = ONLY_X ? xFollowedNow() : null;
      const free = !!followedNow?.has(src.url.toLowerCase());
      if (ONLY_X && !free && (xReadsPaused() || Date.now() - startedAt > X_READ_BUDGET_MS)) {
        skipped.add(src.id);
        fetches.set(src.id, Promise.resolve({ items: [] }));
        continue;
      }
      const p = fetchSource(src, { known: knownNorms });
      fetches.set(src.id, p);
      p.catch(() => {}).finally(startOne);
      return;
      }
    };
    for (let i = 0; i < CONCURRENCY; i++) startOne();
    const outcomeOf = async (id: number) => {
      while (!fetches.has(id)) await new Promise((r) => setTimeout(r, 50));
      return fetches.get(id)!;
    };

    for (const src of sources) {
      try {
        const outcome = await outcomeOf(src.id);
        if (skipped.has(src.id)) {
          if (!xReadsPaused()) timeSkipped++;
          report[src.name] = xReadsPaused() ? "reporté (compte X en pause)" : "reporté (temps écoulé)";
          continue;
        }
        const prevAt = (src as SourceWithCache & { last_fetched_at: string | null }).last_fetched_at;
        if (src.kind === "x") {
          // Score X du post rangé dans points : refresh_clusters s'en sert pour la popularité
          for (const it of outcome.items) if (it.x) it.points = xScore(it.x, baselines.get(src.id) ?? null);
        }
        const r = await processSource(src, outcome, index, touched);
        if (src.kind === "x") await saveXPosts(src, outcome.items);
        report[src.name] = r.status === "not_modified" ? "inchangé" : `${r.added} nouveaux / ${r.fetched}`;
        const day = dayRow(src.id, r, outcome, prevAt);
        must(
          await supabase
            .from("sources")
            .update({
              last_fetched_at: new Date().toISOString(),
              last_status: r.status,
              last_item_count: r.status === "ok" ? r.fetched : undefined,
              last_error: null,
              consecutive_errors: 0,
            })
            .eq("id", src.id),
          "statut de la source",
        );
        days.push(day);
      } catch (e) {
        const msg = errText(e);
        // Refus de X qui vise le compte connecté, pas ce compte-là : simplement reporté au passage suivant
        // (une panne d'un autre type, comme la base, reste une erreur même pendant la pause)
        if (src.kind === "x" && xReadsPaused() && /HTTP (401|403|429) sur api\.x\.com|^X :|lecture X suspendue/.test(msg)) {
          report[src.name] = `reporté (compte X en pause : ${msg.slice(0, 120)})`;
          continue;
        }
        failures++;
        report[src.name] = `ERREUR : ${msg}`;
        days.push({ source_id: src.id, passes: 1, errors: 1 });
        // Un échec de cet enregistrement (base indisponible, réponse ou exception) ne coupe pas les sources suivantes
        try {
        const { error } = await supabase
          .from("sources")
          .update({
            last_fetched_at: new Date().toISOString(),
            last_status: "error",
            last_error: msg.slice(0, 500),
            consecutive_errors: (src as SourceWithCache & { consecutive_errors: number }).consecutive_errors + 1,
          })
          .eq("id", src.id);
        if (error) console.warn(`Statut en erreur non enregistré (${src.name}) : ${error.message}`);
        } catch (e2) {
          console.warn(`Statut en erreur non enregistré (${src.name}) : ${errText(e2)}`);
        }
      }
    }

    // Étapes de fin : chacune isolée (step), une erreur n'empêche pas les suivantes
    // Compteurs du jour par flux
    await step("compteurs des flux", async () => {
      for (let i = 0; i < days.length; i += 300) {
        must(await supabase.rpc("record_source_days", { p_rows: days.slice(i, i + 300), p_at: started }), "compteurs des flux");
      }
    });
    if (ONLY_X) {
      await step("suites de fil X", () => saveXThreadParts(new Map(sources.map((s) => [s.url.toLowerCase(), s.id]))));
      // Posts X publiés avant la news qu'ils citent : rattachés maintenant
      await step("rattachement des posts X", async () => {
        for (const id of await reattachXPosts()) touched.add(id);
      });
    }
    const ids = [...touched];
    // Recalcul des clusters par paquets de 500 : un paquet en échec n'empêche pas les suivants
    for (let i = 0; i < ids.length; i += 500) {
      await step(`recalcul des clusters ${i + 1}-${Math.min(i + 500, ids.length)}`, async () => {
        await rpcSplit((part) => supabase.rpc("refresh_clusters", { p_ids: part }), ids.slice(i, i + 500), "recalcul des clusters");
      });
    }
    // Résumé X des news (posts, vues, pépites), fusions de l'IA comprises
    if (ONLY_X) {
      await step("résumé X des news", async () => {
        must(await supabase.rpc("refresh_x_stats", { p_days: 4 }), "résumé X des news");
      });
    }
    // Sujets suivis : rattache les news touchées aux sujets d'Emmanuel
    for (let i = 0; i < ids.length; i += 500) {
      await step(`sujets suivis ${i + 1}-${Math.min(i + 500, ids.length)}`, async () => {
        await rpcSplit((part) => supabase.rpc("refresh_topic_matches", { p_topic: null, p_ids: part, p_days: 14 }), ids.slice(i, i + 500), "sujets suivis");
      });
    }
    if (!ONLY_X) {
      // Texte complet des nouveaux articles
      await step("texte complet", async () => {
        try {
          texts = await fillTexts(startedAt);
          console.log(`Texte complet : ${JSON.stringify(texts)}`);
        } catch (e) {
          texts = errText(e);
          throw e;
        }
      });
      // Tendances : compte des news par semaine terminée
      await step("tendances", async () => {
        must(await onceMoreOnTimeout(() => supabase.rpc("refresh_weekly_counts", { p_recent: 2 }), "tendances"), "tendances");
      });
      await step("nettoyage", async () => {
        pruned = must(await supabase.rpc("prune", { p_days: RETENTION_DAYS }), "nettoyage");
      });
    }
  } catch (e) {
    // Erreur avant les étapes de fin (lecture des sources, index récent) : passage en erreur
    fatal = e;
    hasFatal = true;
  } finally {
    // Le journal est toujours écrit, même après une erreur : le site s'en sert pour ses témoins
    const xPaused = ONLY_X && xReadsPaused();
    const stepFailed = Object.keys(stepErrors).length > 0;
    const status = hasFatal
      ? "error"
      : xPaused
        ? "partial"
        : failures === sourceCount && sourceCount > 0
          ? "error"
          : stepFailed || failures > sourceCount * 0.1
            ? "partial"
            : "ok"; // quelques sources en panne (10 % au plus) : passage normal, elles sont signalées dans Réglages
    const { error } = await supabase.from("runs").insert({
      kind: ONLY_X ? "collect_x" : "collect",
      status,
      started_at: started,
      finished_at: new Date().toISOString(),
      summary: {
        clusters_touched: touched.size,
        failures,
        pruned,
        texts,
        sources: report,
        ...(stepFailed ? { step_errors: stepErrors } : {}),
        ...(hasFatal ? { error: errText(fatal).slice(0, 500) } : {}),
        ...(ONLY_X ? { comptes_x: xAccountsReport(), fil_abonnements: xHomeReport(), ...shortLinkStats(), reportes_temps: timeSkipped } : {}),
      },
    });
    if (error) {
      console.error(`Journal de collecte non écrit : ${error.message}`);
      process.exitCode = 1;
    }
    console.table(report);
    console.log(`Statut : ${status}, ${failures} source(s) en erreur sur ${sourceCount}.`);
    if (stepFailed) console.log(`::warning title=Étapes de fin en échec::${Object.keys(stepErrors).join(", ")}`);
    // Le compte X connecté a été freiné ou refusé : les comptes restants sont reportés au passage suivant,
    // le job reste en succès, avec une alerte visible dans GitHub et le statut « partial » dans le journal
    // Compte X en pause (refus, verrouillage) ou passage sans aucun post lu : le job passe en échec (rouge,
    // e-mail de GitHub) pour qu'on prévienne Emmanuel aussitôt (demande du 1/12, après un verrouillage resté invisible)
    const xSeen = ONLY_X
      ? Object.values(report).reduce((a, v) => a + (+(/^\d+ nouveaux \/ (\d+)/.exec(String(v))?.[1] ?? 0)), 0)
      : 0;
    if (xPaused) {
      console.log(`::error title=Compte X en pause::${JSON.stringify(xAccountsReport())} ; lecture arrêtée, se connecter sur x.com si le compte est verrouillé`);
      process.exitCode = 1;
    } else if (ONLY_X && !hasFatal && sourceCount > 0 && xSeen === 0) {
      console.log(`::error title=Collecte X vide::aucun post lu sur ${sourceCount} comptes`);
      process.exitCode = 1;
    }
    if (status === "error") process.exitCode = 1;
  }
  if (hasFatal) throw fatal;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Appel par paquet d'ids : si la base dépasse son délai, le paquet est recoupé en deux et chaque moitié réessayée
 * (jusqu'à 60 ids). Une fonction qui dépasse son délai n'a rien écrit : réessayer est sans risque. Le 07/12, « sujets
 * suivis » échouait ainsi environ une collecte sur quinze, et ses news n'étaient plus rattachées aux sujets.
 */
async function rpcSplit(
  call: (part: number[]) => PromiseLike<{ error: { message: string; code?: string } | null }>,
  ids: number[],
  what: string,
): Promise<void> {
  const res = await call(ids);
  if (!res.error) return;
  if (!isDbTimeout(res.error) || ids.length <= 60) throw new Error(`${what} : ${res.error.message}`);
  const half = Math.ceil(ids.length / 2);
  console.warn(`${what} : délai dépassé en base sur ${ids.length} news, nouvel essai en deux paquets.`);
  await rpcSplit(call, ids.slice(0, half), what);
  await rpcSplit(call, ids.slice(half), what);
}
