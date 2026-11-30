import "server-only";
import { db } from "@/lib/supabase";

/** Acteurs masqués par Emmanuel (Réglages > Sujets). Vide si la table n'existe pas encore (migration pas appliquée). */
export async function getHiddenActors(): Promise<string[]> {
  const { data, error } = await db().from("actor_prefs").select("slug");
  if (error) return [];
  return ((data ?? []) as { slug: string }[]).map((r) => r.slug);
}
