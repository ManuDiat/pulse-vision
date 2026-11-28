"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { viewBySlug } from "@/lib/views";

/** Compte une ouverture de vue. Appelé par le navigateur une fois la vue affichée (pas lors d'une prélecture). */
export async function countViewOpen(slug: string): Promise<void> {
  await requireAuth();
  if (typeof slug !== "string" || !viewBySlug.get(slug)?.ready) return;
  const { error } = await db().rpc("view_usage_hit", { p_view: slug });
  // Un échec ne bloque rien, mais il doit se voir dans les journaux : sinon une vue resterait à zéro à tort
  if (error) console.error(`view_usage_hit(${slug}) : ${error.message}`);
}
