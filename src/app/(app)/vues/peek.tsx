"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { getTopics, topicMap } from "@/lib/topics";

/**
 * Carte complète d'une news, pour l'ouvrir par-dessus une vue sans quitter la page.
 * Renvoie la carte du site (la même que dans le Fil et le Briefing), ou null si la news est introuvable.
 */
export async function peekCard(id: number) {
  await requireAuth();
  if (!Number.isInteger(id) || id <= 0) return null;
  const supabase = db();
  const [{ data, error }, { data: cats }, topics] = await Promise.all([
    supabase.from("clusters").select(CLUSTER_SELECT).eq("id", id).gt("source_count", 0).maybeSingle(),
    supabase.from("categories").select("slug, name"),
    getTopics(),
  ]);
  if (error || !data) return null;
  const c = data as unknown as Cluster;
  const catName = new Map(((cats ?? []) as { slug: string; name: string }[]).map((x) => [x.slug, x.name]));
  return <NewsCard c={c} categoryName={c.category ? catName.get(c.category) : undefined} topics={topicMap(topics)} />;
}
