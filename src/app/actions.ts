"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { isReason, type Reason } from "@/lib/reasons";

export type Feedback = { verdict: number | null; reason: Reason | null };
const toFeedback = (row: { verdict: number | null; verdict_reason: string | null }): Feedback => ({
  verdict: row.verdict,
  reason: isReason(row.verdict_reason) ? row.verdict_reason : null,
});

/**
 * Fixe l'avis d'une news : « Plus comme ça » (1), « Moins comme ça » (−1, raison facultative) ou aucun (null).
 * Intention explicite, jamais une bascule : rejouer la même demande donne le même état, quel que soit l'ordre
 * d'arrivée des clics. `onlyIfRejected` : « retirer ce rejet », sans effet si la news n'est plus rejetée.
 * Renvoie l'état enregistré. Pas de revalidatePath : les boutons gardent cet état, et recharger toute la page à
 * chaque avis relançait toutes ses lectures. L'ordre suit au prochain chargement de la page.
 */
export async function setFeedbackState(
  clusterId: number,
  verdict: 1 | -1 | null,
  reason: Reason | null = null,
  onlyIfRejected = false,
): Promise<{ ok: boolean; state?: Feedback; error?: string }> {
  await requireAuth();
  if (!Number.isSafeInteger(clusterId) || clusterId <= 0 || (verdict !== 1 && verdict !== -1 && verdict !== null) || (reason !== null && (!isReason(reason) || verdict !== -1)))
    return { ok: false, error: "Avis invalide" };
  const supabase = db();
  let q = supabase
    .from("clusters")
    .update({ verdict, verdict_reason: reason, verdict_at: verdict === null ? null : new Date().toISOString() })
    .eq("id", clusterId);
  if (onlyIfRejected) q = q.eq("verdict", -1);
  const { data, error } = await q.select("verdict, verdict_reason");
  if (error) {
    console.error("setFeedbackState", clusterId, error.code, error.message);
    return { ok: false, error: "Avis non enregistré, réessaie" };
  }
  const row = (data as { verdict: number | null; verdict_reason: string | null }[] | null)?.[0];
  if (row) return { ok: true, state: toFeedback(row) };
  // Rien de modifié : news effacée, ou (onlyIfRejected) plus rejetée ; on renvoie son état réel
  const { data: cur, error: readError } = await supabase.from("clusters").select("verdict, verdict_reason").eq("id", clusterId).maybeSingle();
  if (readError) console.error("setFeedbackState lecture", clusterId, readError.code, readError.message);
  if (!cur) return { ok: false, error: "News introuvable" };
  return { ok: true, state: toFeedback(cur as { verdict: number | null; verdict_reason: string | null }) };
}
