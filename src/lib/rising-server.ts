import "server-only";
import { cache } from "react";
import { db } from "@/lib/supabase";
import type { Rising } from "@/lib/rising";

/** Une seule lecture par requête, partagée entre les cartes et le bloc de l'accueil ; une panne donne une liste vide. */
export const getRising = cache(async (): Promise<Map<number, Rising>> => {
  try {
    const { data, error } = await db().rpc("news_rising");
    if (error) return new Map();
    return new Map(((data ?? []) as Rising[]).map((r) => [r.cluster_id, r]));
  } catch {
    return new Map();
  }
});
