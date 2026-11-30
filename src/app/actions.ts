"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { isReason, type Reason } from "@/lib/reasons";

type Feedback = { verdict: number | null; reason: Reason | null };
const toFeedback = (row: { verdict: number | null; verdict_reason: string | null }): Feedback => ({
  verdict: row.verdict,
  reason: isReason(row.verdict_reason) ? row.verdict_reason : null,
});

/** Enregistre « Plus comme ça » / intéressant (1) ou « Moins comme ça » / pas pour moi (-1). Recliquer annule. Renvoie l'état enregistré. */
export async function setFeedback(clusterId: number, verdict: 1 | -1): Promise<{ ok: boolean; state?: Feedback; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || (verdict !== 1 && verdict !== -1)) return { ok: false, error: "Paramètres invalides" };
  const { data, error } = await db().rpc("set_feedback", { p_id: clusterId, p_verdict: verdict });
  const row = (data as { verdict: number | null; verdict_reason: string | null }[] | null)?.[0];
  if (error || !row) return { ok: false, error: error?.message ?? "News introuvable" };
  // Pas de revalidatePath : FeedbackButtons garde l'état renvoyé ici, et recharger toute la page à chaque avis
  // relançait toutes ses lectures. L'ordre et les cartes masquées suivent au prochain chargement de la page.
  return { ok: true, state: toFeedback(row) };
}

/** Raison facultative d'un « Moins comme ça » (« Pas pour moi ») ; la même raison une seconde fois l'enlève. */
export async function setFeedbackReason(clusterId: number, reason: Reason): Promise<{ ok: boolean; state?: Feedback; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || !isReason(reason)) return { ok: false, error: "Paramètres invalides" };
  const { data, error } = await db().rpc("set_feedback_reason", { p_id: clusterId, p_reason: reason });
  const row = (data as { verdict: number | null; verdict_reason: string | null }[] | null)?.[0];
  if (error) return { ok: false, error: error.message };
  if (!row) return { ok: false, error: "Clique d'abord sur « Moins comme ça »" };
  return { ok: true, state: toFeedback(row) };
}
