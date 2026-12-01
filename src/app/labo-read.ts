"use server";
/**
 * Lecture d'une news dans la carte adaptative du labo (choix d'Emmanuel le 1/12/2026) : quand la carte est
 * ouverte au cran Contexte ou Lecture, on garde ce qu'elle montrait, pour l'encart Mémoire de la visite
 * suivante. Rien n'est généré : aucune IA. Une seule ligne par news (la dernière lecture).
 */
import { db } from "@/lib/supabase";
import { requireAuth } from "@/lib/session";
import { loadFull } from "@/lib/tiers";
import { getReadLang } from "@/lib/readlang-server";
import { snapshotOf } from "@/lib/memory";

export async function recordRead(id: number): Promise<{ ok: boolean }> {
  await requireAuth();
  if (!Number.isInteger(id) || id <= 0) return { ok: false };
  const supabase = db();
  const [{ byId }, mode] = await Promise.all([loadFull(supabase, [id]), getReadLang()]);
  const c = byId.get(id);
  if (!c) return { ok: false };
  const snap = snapshotOf(c, mode);
  const { error } = await supabase.from("cluster_reads").upsert({ cluster_id: id, read_at: new Date().toISOString(), ...snap }, { onConflict: "cluster_id" });
  return { ok: !error };
}
