// Collecte horaire : lit toutes les sources actives, dédoublonne, regroupe
// les articles qui parlent de la même news et calcule la popularité.
// Lancement : npx tsx scripts/collect.ts   (variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY)
import { db } from "./lib/db";
import { fetchSource, type RawItem, type Source } from "./lib/fetchers";
import { looksLikeAI, normalizeTitle, normalizeUrl, similarity, titleTokens } from "./lib/text";

const supabase = db();
const CLUSTER_WINDOW_DAYS = 4;
const SIMILARITY_THRESHOLD = 0.55;
const MIN_TOKENS_FOR_FUZZY = 4;
const RETENTION_DAYS = 90;

type IndexedArticle = { cluster_id: number; tokens: Set<string> };

async function loadRecentIndex(): Promise<IndexedArticle[]> {
  const since = new Date(Date.now() - CLUSTER_WINDOW_DAYS * 86400_000).toISOString();
  const out: IndexedArticle[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("articles")
      .select("cluster_id, title_norm")
      .gte("fetched_at", since)
      .range(from, from + 999);
    if (error) throw error;
    for (const a of data) out.push({ cluster_id: a.cluster_id, tokens: titleTokens(a.title_norm) });
    if (data.length < 1000) break;
  }
  return out;
}

function findCluster(index: IndexedArticle[], tokens: Set<string>): number | null {
  if (tokens.size < MIN_TOKENS_FOR_FUZZY) return null;
  let best: { id: number; score: number } | null = null;
  for (const a of index) {
    if (a.tokens.size < MIN_TOKENS_FOR_FUZZY) continue;
    const s = similarity(tokens, a.tokens);
    if (s >= SIMILARITY_THRESHOLD && (!best || s > best.score)) best = { id: a.cluster_id, score: s };
  }
  return best?.id ?? null;
}

async function processSource(
  src: Source,
  index: IndexedArticle[],
  touched: Set<number>,
): Promise<{ fetched: number; added: number }> {
  let items: RawItem[] = await fetchSource(src);
  if (src.needs_ai_filter) {
    items = items.filter((it) => looksLikeAI(`${it.title} ${it.excerpt ?? ""}`));
  }

  // Dédoublonnage dans le lot lui-même
  const byNorm = new Map<string, RawItem>();
  for (const it of items) byNorm.set(normalizeUrl(it.url), it);

  const norms = [...byNorm.keys()];
  const existing = new Map<string, { id: number; cluster_id: number }>();
  for (let i = 0; i < norms.length; i += 100) {
    const { data, error } = await supabase
      .from("articles")
      .select("id, cluster_id, url_norm")
      .in("url_norm", norms.slice(i, i + 100));
    if (error) throw error;
    for (const a of data) existing.set(a.url_norm, { id: a.id, cluster_id: a.cluster_id });
  }

  let added = 0;
  for (const [urlNorm, it] of byNorm) {
    const known = existing.get(urlNorm);
    if (known) {
      // Déjà vu : on rafraîchit les signaux de popularité
      if (it.points !== undefined || it.comments !== undefined) {
        await supabase
          .from("articles")
          .update({ points: it.points ?? 0, comments: it.comments ?? 0 })
          .eq("id", known.id);
        touched.add(known.cluster_id);
      }
      continue;
    }

    const titleNorm = normalizeTitle(it.title);
    const tokens = titleTokens(titleNorm);
    let clusterId = findCluster(index, tokens);

    if (clusterId === null) {
      const { data, error } = await supabase
        .from("clusters")
        .insert({
          title: it.title.slice(0, 500),
          published_at: it.published_at ?? null,
          category: src.default_category,
        })
        .select("id")
        .single();
      if (error) throw error;
      clusterId = data.id as number;
    }

    const { error } = await supabase.from("articles").insert({
      source_id: src.id,
      cluster_id: clusterId,
      url: it.url,
      url_norm: urlNorm,
      title: it.title.slice(0, 500),
      title_norm: titleNorm,
      excerpt: it.excerpt ?? null,
      author: it.author ?? null,
      discussion_url: it.discussion_url ?? null,
      points: it.points ?? 0,
      comments: it.comments ?? 0,
      published_at: it.published_at ?? null,
    });
    if (error) {
      if (error.code === "23505") continue; // inséré entre-temps par une autre source
      throw error;
    }
    index.push({ cluster_id: clusterId, tokens });
    touched.add(clusterId);
    added++;
  }
  return { fetched: items.length, added };
}

/** Popularité 0..100 : nombre de sources qui reprennent la news + engagement (votes, commentaires). */
async function refreshClusters(ids: number[]) {
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await supabase
      .from("articles")
      .select("cluster_id, source_id, points, comments, published_at, fetched_at")
      .in("cluster_id", chunk);
    if (error) throw error;

    const groups = new Map<number, typeof data>();
    for (const a of data) {
      const g = groups.get(a.cluster_id) ?? [];
      g.push(a);
      groups.set(a.cluster_id, g);
    }
    for (const [id, arts] of groups) {
      const sources = new Set(arts.map((a) => a.source_id)).size;
      const engagement = arts.reduce(
        (s, a) => s + Math.log10(1 + a.points) + 0.6 * Math.log10(1 + a.comments),
        0,
      );
      const popularity = Math.min(100, Math.round(10 * sources + 12 * engagement));
      const dates = arts.map((a) => a.published_at).filter(Boolean) as string[];
      const lastSeen = arts.map((a) => a.fetched_at).sort().at(-1);
      await supabase
        .from("clusters")
        .update({
          source_count: sources,
          popularity,
          published_at: dates.sort()[0] ?? null,
          last_seen_at: lastSeen,
        })
        .eq("id", id);
    }
  }
}

async function prune() {
  const before = new Date(Date.now() - RETENTION_DAYS * 86400_000).toISOString();
  const { data: liked } = await supabase.from("feedback").select("cluster_id");
  const keep = (liked ?? []).map((f) => f.cluster_id);
  let q = supabase.from("clusters").delete().lt("last_seen_at", before);
  if (keep.length) q = q.not("id", "in", `(${keep.join(",")})`);
  await q;
}

async function main() {
  const started = new Date().toISOString();
  const { data: sources, error } = await supabase.from("sources").select("*").eq("active", true);
  if (error) throw error;

  const index = await loadRecentIndex();
  const touched = new Set<number>();
  const report: Record<string, string> = {};

  // Séquentiel : simple et évite les doublons de clusters entre sources
  for (const src of sources as Source[]) {
    try {
      const { fetched, added } = await processSource(src, index, touched);
      report[src.name] = `${added} nouveaux / ${fetched}`;
      await supabase
        .from("sources")
        .update({ last_fetched_at: new Date().toISOString(), last_item_count: fetched, last_error: null })
        .eq("id", src.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      report[src.name] = `ERREUR : ${msg}`;
      await supabase
        .from("sources")
        .update({ last_fetched_at: new Date().toISOString(), last_error: msg.slice(0, 500) })
        .eq("id", src.id);
    }
  }

  await refreshClusters([...touched]);
  await prune();

  await supabase.from("runs").insert({
    kind: "collect",
    started_at: started,
    finished_at: new Date().toISOString(),
    summary: { clusters_touched: touched.size, sources: report },
  });
  console.table(report);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
