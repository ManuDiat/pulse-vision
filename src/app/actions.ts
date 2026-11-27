"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { isReason, type Reason } from "@/lib/reasons";

type Feedback = { verdict: number | null; reason: Reason | null };
const toFeedback = (row: { verdict: number | null; verdict_reason: string | null }): Feedback => ({
  verdict: row.verdict,
  reason: isReason(row.verdict_reason) ? row.verdict_reason : null,
});

/** Enregistre « intéressant » (1) ou « pas pour moi » (-1). Recliquer annule. Renvoie l'état enregistré. */
export async function setFeedback(clusterId: number, verdict: 1 | -1): Promise<{ ok: boolean; state?: Feedback; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || (verdict !== 1 && verdict !== -1)) return { ok: false, error: "Paramètres invalides" };
  const { data, error } = await db().rpc("set_feedback", { p_id: clusterId, p_verdict: verdict });
  const row = (data as { verdict: number | null; verdict_reason: string | null }[] | null)?.[0];
  if (error || !row) return { ok: false, error: error?.message ?? "News introuvable" };
  // Après « Pas pour moi », la carte reste affichée le temps de choisir une raison :
  // elle disparaîtra au prochain chargement de la page.
  if (row.verdict !== -1) revalidatePath("/", "layout");
  return { ok: true, state: toFeedback(row) };
}

/** Raison facultative d'un « Pas pour moi » ; la même raison une seconde fois l'enlève. */
export async function setFeedbackReason(clusterId: number, reason: Reason): Promise<{ ok: boolean; state?: Feedback; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || !isReason(reason)) return { ok: false, error: "Paramètres invalides" };
  const { data, error } = await db().rpc("set_feedback_reason", { p_id: clusterId, p_reason: reason });
  const row = (data as { verdict: number | null; verdict_reason: string | null }[] | null)?.[0];
  if (error) return { ok: false, error: error.message };
  if (!row) return { ok: false, error: "Clique d'abord sur « Pas pour moi »" };
  return { ok: true, state: toFeedback(row) };
}
