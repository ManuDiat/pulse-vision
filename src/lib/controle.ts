/**
 * Réglages > Contrôle : les exemples du jeu de contrôle (control_items, migration 0059) qu'Emmanuel annote.
 * Seuls ceux sans étiquette à la construction du jeu sont proposés (vote et consigne exclus). La note de
 * l'IA, le côté réglage/test et la remarque du jeu ne quittent jamais le serveur : ils biaiseraient la réponse.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PENDING, shownTitle, type English } from "@/lib/foreign";
import { chunks } from "@/lib/tiers";

export const JEU_VERSION = "jeu-v1";

/** Réponse donnée dans la section : oui (même événement / plus comme ça), non, ne sait pas */
export type ControlAnswer = "oui" | "non" | "nsp";

export type ControlCard = {
  id: number;
  kind: "xlink" | "notation";
  answer: ControlAnswer | null;
  news: { title: string; lang: string | null; summary: string | null; at: string | null; sources: string[] };
  /** Paire X seulement : le post */
  post?: { author: string | null; text: string; lang: string | null; at: string | null };
};

type Item = { id: number; kind: "xlink" | "notation"; cluster_id: number; article_id: number | null; tweet_id: string | null; expected: number | null; label_source: string | null; unsure_at: string | null };
type ClusterRow = { id: number; title: string; title_fr: string | null; summary_fr: string | null; summary_en: string | null; lang: string | null; title_en: string | null; published_at: string | null; first_seen_at: string };

/** Exemples à annoter (et déjà annotés dans la section), avec la réponse actuelle */
const queue = (s: SupabaseClient) =>
  s
    .from("control_items")
    .select("id, kind, cluster_id, article_id, tweet_id, expected, label_source, unsure_at")
    .eq("jeu_version", JEU_VERSION)
    .or("label_source.is.null,label_source.eq.annotation")
    .order("id");

export function answerOf(i: Pick<Item, "kind" | "expected" | "unsure_at">): ControlAnswer | null {
  if (i.expected === 1) return "oui";
  if (i.expected === 0 || i.expected === -1) return "non";
  return i.unsure_at ? "nsp" : null;
}

/** Nombre d'exemples encore sans réponse (ligne de Réglages > Apprentissage) ; null si la lecture échoue */
export async function controlPending(s: SupabaseClient): Promise<number | null> {
  const { count, error } = await s
    .from("control_items")
    .select("id", { count: "exact", head: true })
    .eq("jeu_version", JEU_VERSION)
    .is("label_source", null)
    .is("unsure_at", null);
  return error ? null : (count ?? 0);
}

async function inParts<T>(ids: (number | string)[], read: (part: (number | string)[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunks([...new Set(ids)], 200)) {
    const { data, error } = await read(part);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

/** Les cartes, paires X d'abord puis news, dans l'ordre du jeu */
export async function loadControlCards(s: SupabaseClient): Promise<ControlCard[]> {
  const { data, error } = await queue(s);
  if (error) throw new Error(error.message);
  const items = (data ?? []) as Item[];
  if (!items.length) return [];

  // La news actuelle : celle du premier article (il suit les fusions), sinon la news d'origine
  const anchors = await inParts<{ id: number; cluster_id: number | null }>(
    items.map((i) => i.article_id).filter((a): a is number => a != null),
    (p) => s.from("articles").select("id, cluster_id").in("id", p),
  );
  const anchorCluster = new Map(anchors.filter((a) => a.cluster_id != null).map((a) => [a.id, a.cluster_id!]));
  const clusterOf = (i: Item) => (i.article_id != null ? anchorCluster.get(i.article_id) : undefined) ?? i.cluster_id;

  const posts = await inParts<{ tweet_id: string; source_id: number; text: string | null; posted_at: string; article_id: number | null }>(
    items.map((i) => i.tweet_id).filter((t): t is string => !!t),
    (p) => s.from("x_posts").select("tweet_id, source_id, text, posted_at, article_id").in("tweet_id", p),
  );
  const postBy = new Map(posts.map((p) => [p.tweet_id, p]));
  // News du post (pour la traduction d'un post étranger) : son article
  const postArts = await inParts<{ id: number; cluster_id: number | null }>(
    posts.map((p) => p.article_id).filter((a): a is number => a != null),
    (p) => s.from("articles").select("id, cluster_id").in("id", p),
  );
  const postCluster = new Map(postArts.filter((a) => a.cluster_id != null).map((a) => [a.id, a.cluster_id!]));

  const newsIds = [...items.map(clusterOf), ...postCluster.values()];
  const clusters = await inParts<ClusterRow>(newsIds, (p) =>
    s.from("clusters").select("id, title, title_fr, summary_fr, summary_en, lang, title_en, published_at, first_seen_at").in("id", p),
  );
  const cluster = new Map(clusters.map((c) => [c.id, c]));

  // Sources de chaque news : les mentions de ses articles
  const arts = await inParts<{ id: number; cluster_id: number }>(items.map(clusterOf), (p) => s.from("articles").select("id, cluster_id").in("cluster_id", p));
  const ments = await inParts<{ article_id: number; source_id: number }>(
    arts.map((a) => a.id),
    (p) => s.from("mentions").select("article_id, source_id").in("article_id", p),
  );
  const srcIds = [...ments.map((m) => m.source_id), ...posts.map((p) => p.source_id)];
  const srcs = await inParts<{ id: number; name: string; lang: string | null }>(srcIds, (p) => s.from("sources").select("id, name, lang").in("id", p));
  const src = new Map(srcs.map((x) => [x.id, x]));
  const artCluster = new Map(arts.map((a) => [a.id, a.cluster_id]));
  const sourcesOf = new Map<number, string[]>();
  for (const m of [...ments].sort((a, b) => a.article_id - b.article_id)) {
    const c = artCluster.get(m.article_id);
    const name = src.get(m.source_id)?.name;
    if (c == null || !name) continue;
    const l = sourcesOf.get(c) ?? [];
    if (!l.includes(name)) l.push(name);
    sourcesOf.set(c, l);
  }

  const english = (c: ClusterRow | undefined): English | null => (c ? { lang: c.lang, title_en: c.title_en } : null);
  const cards = items.map((i): ControlCard => {
    const c = cluster.get(clusterOf(i));
    // Titre : jamais le texte d'origine d'une source étrangère (shownTitle), à défaut le titre français
    const shown = c ? shownTitle(c.title, c.lang, english(c)) : null;
    const title = shown?.text ?? c?.title_fr ?? (c ? PENDING : "News retirée de la base");
    const card: ControlCard = {
      id: i.id,
      kind: i.kind,
      answer: answerOf(i),
      news: {
        title,
        lang: shown?.lang ?? null,
        summary: (shown?.lang ? (c?.summary_en ?? c?.summary_fr) : (c?.summary_fr ?? c?.summary_en)) ?? null,
        at: c ? (c.published_at ?? c.first_seen_at) : null,
        sources: (c && sourcesOf.get(c.id)?.slice(0, 6)) || [],
      },
    };
    if (i.kind === "xlink") {
      const p = i.tweet_id ? postBy.get(i.tweet_id) : undefined;
      const s0 = p ? src.get(p.source_id) : undefined;
      const pc = p?.article_id != null ? cluster.get(postCluster.get(p.article_id) ?? -1) : undefined;
      const text = p?.text ? shownTitle(p.text, s0?.lang, english(pc)) : null;
      card.post = {
        author: s0?.name ?? null,
        text: p ? (text?.text ?? (p.text ? PENDING : "Post sans texte")) : "Post retiré de la base",
        lang: text?.lang ?? null,
        at: p?.posted_at ?? null,
      };
    }
    return card;
  });
  return [...cards.filter((c) => c.kind === "xlink"), ...cards.filter((c) => c.kind === "notation")];
}
