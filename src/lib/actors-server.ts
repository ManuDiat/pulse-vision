import "server-only";
import { db } from "@/lib/supabase";

/**
 * Acteurs masqués par Emmanuel (Réglages > Sujets). Vide seulement si la table n'existe pas encore (migration
 * pas appliquée) ; toute autre erreur remonte, pour ne pas faire réapparaître en silence les acteurs masqués.
 */
export async function getHiddenActors(): Promise<string[]> {
  const { data, error } = await db().from("actor_prefs").select("slug");
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return [];
    throw new Error(`Acteurs masqués illisibles : ${error.message}`);
  }
  return ((data ?? []) as { slug: string }[]).map((r) => r.slug);
}
