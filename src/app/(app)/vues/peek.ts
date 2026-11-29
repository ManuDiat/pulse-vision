"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, type Cluster } from "@/components/NewsCard";
import { getTopics, type Topic } from "@/lib/topics";

export type PeekResult =
  | { status: "ok"; c: Cluster; categoryName: string | null; topics: Topic[] }
  | { status: "missing" }
  | { status: "error" };

/**
 * Données de la carte complète d'une news, pour l'ouvrir par-dessus une vue (CardPeek la dessine avec NewsCard).
 * Même règle de visibilité que la loupe : news avec au moins une source, et pas écartée (sauf si tu l'as jugée intéressante).
 */
export async function peekCard(id: number): Promise<PeekResult> {
  await requireAuth();
  if (!Number.isInteger(id) || id <= 0) return { status: "missing" };
  const supabase = db();
  const [{ data, error }, { data: cats }, topics] = await Promise.all([
    supabase
      .from("clusters")
      .select(CLUSTER_SELECT)
      .eq("id", id)
      .gt("source_count", 0)
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
      .maybeSingle(),
    supabase.from("categories").select("slug, name"),
    getTopics(),
  ]);
  if (error) {
    console.error(`peekCard(${id}) : ${error.message}`);
    return { status: "error" };
  }
  if (!data) return { status: "missing" };
  const c = data as unknown as Cluster;
  const categoryName = ((cats ?? []) as { slug: string; name: string }[]).find((x) => x.slug === c.category)?.name ?? null;
  return { status: "ok", c, categoryName, topics };
}
