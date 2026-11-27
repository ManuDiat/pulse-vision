"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { isReason, type Reason } from "@/lib/reasons";

/** Enregistre « intéressant » (1) ou « pas intéressant » (-1). Recliquer annule. */
export async function setFeedback(clusterId: number, verdict: 1 | -1): Promise<{ ok: boolean; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || (verdict !== 1 && verdict !== -1)) return { ok: false, error: "Paramètres invalides" };
  const supabase = db();
  const { data, error } = await supabase.from("clusters").select("verdict").eq("id", clusterId).maybeSingle();
  if (error || !data) return { ok: false, error: error?.message ?? "News introuvable" };
  const next = data.verdict === verdict ? null : verdict;
  const upd = await supabase
    .from("clusters")
    .update({ verdict: next, verdict_at: next === null ? null : new Date().toISOString(), verdict_reason: null })
    .eq("id", clusterId);
  if (upd.error) return { ok: false, error: upd.error.message };
  // Après « Pas pour moi », la carte reste affichée le temps de choisir une raison :
  // elle disparaîtra au prochain chargement de la page.
  if (next !== -1) revalidatePath("/", "layout");
  return { ok: true };
}

/** Raison facultative d'un « Pas pour moi » ; la même raison une seconde fois l'enlève. */
export async function setFeedbackReason(clusterId: number, reason: Reason): Promise<{ ok: boolean; reason?: Reason | null; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || !isReason(reason)) return { ok: false, error: "Paramètres invalides" };
  const supabase = db();
  const { data, error } = await supabase.from("clusters").select("verdict, verdict_reason").eq("id", clusterId).maybeSingle();
  if (error || !data) return { ok: false, error: error?.message ?? "News introuvable" };
  if (data.verdict !== -1) return { ok: false, error: "Clique d'abord sur « Pas pour moi »" };
  const next = data.verdict_reason === reason ? null : reason;
  const upd = await supabase.from("clusters").update({ verdict_reason: next }).eq("id", clusterId).eq("verdict", -1);
  if (upd.error) return { ok: false, error: upd.error.message };
  return { ok: true, reason: next };
}
