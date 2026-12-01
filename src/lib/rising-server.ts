import "server-only";
import { cache } from "react";
import { cachedRpc } from "@/lib/cached";
import type { Rising } from "@/lib/rising";

/**
 * Une seule lecture par requête, partagée entre les cartes et le bloc de l'accueil ; une panne donne une liste vide.
 * Le calcul (≈ 0,5 s) est gardé 2 minutes (src/lib/cached.ts) : il ne bouge qu'avec la collecte.
 */
export const getRising = cache(async (): Promise<Map<number, Rising>> => {
  try {
    const { data, error } = await cachedRpc<Rising[]>("news_rising");
    if (error) return new Map();
    return new Map(((data ?? []) as Rising[]).map((r) => [r.cluster_id, r]));
  } catch {
    return new Map();
  }
});
