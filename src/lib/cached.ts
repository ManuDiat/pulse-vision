import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/supabase";

/**
 * Mémoire courte des lectures lentes et identiques pour tout le monde (vitesse du site, 2026-12-01).
 * Les news ne changent qu'à chaque collecte (toutes les heures) : garder un résultat 2 minutes ne se voit pas,
 * et évite de relancer à chaque clic un calcul de plusieurs centaines de millisecondes sur la base gratuite.
 * Rien ici ne dépend des avis d'Emmanuel : les filtres « Pas pour moi » restent appliqués après, à chaque visite.
 * Une lecture ratée n'est jamais gardée : la suivante réessaie.
 */
export const SHORT_CACHE_SECONDS = 120;

const rpcCached = unstable_cache(
  async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await db().rpc(name, args);
    if (error) throw new Error(error.message);
    return (data ?? null) as unknown;
  },
  ["rpc-court-v1"],
  { revalidate: SHORT_CACHE_SECONDS, tags: ["memoire-courte"] },
);

/** Appel d'une fonction de la base, gardé 2 minutes (même nom et mêmes paramètres = même résultat) */
export async function cachedRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<{ data: T | null; error: { message: string } | null }> {
  try {
    return { data: (await rpcCached(name, args)) as T, error: null };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
}
