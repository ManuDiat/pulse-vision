"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { answerOf, JEU_VERSION, type ControlAnswer } from "@/lib/controle";

const ANSWERS = new Set<ControlAnswer>(["oui", "non", "nsp"]);

/**
 * Réponse d'Emmanuel sur un exemple du jeu de contrôle (Réglages > Contrôle) ; null efface la réponse (Annuler).
 * N'écrit que sur un exemple sans étiquette ou déjà annoté ici : un vote ou une consigne n'est jamais écrasé.
 */
export async function setControlAnswer(id: number, answer: ControlAnswer | null): Promise<{ ok: boolean; answer?: ControlAnswer | null; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(id) || id <= 0 || (answer !== null && !ANSWERS.has(answer))) return { ok: false, error: "Paramètres invalides" };
  const supabase = db();
  const editable = "label_source.is.null,label_source.eq.annotation";
  const { data: item, error: readError } = await supabase.from("control_items").select("kind").eq("id", id).eq("jeu_version", JEU_VERSION).or(editable).maybeSingle();
  if (readError) return { ok: false, error: readError.message };
  if (!item) return { ok: false, error: "Exemple introuvable ou déjà étiqueté" };
  const now = new Date().toISOString();
  // Paire X : 1 même événement, 0 pas le même ; news : 1 plus comme ça, -1 moins comme ça
  const no = (item as { kind: string }).kind === "xlink" ? 0 : -1;
  const patch =
    answer === "oui" || answer === "non"
      ? { expected: answer === "oui" ? 1 : no, label_source: "annotation", label_at: now, unsure_at: null }
      : { expected: null, label_source: null, label_at: null, unsure_at: answer === "nsp" ? now : null };
  const { data, error } = await supabase
    .from("control_items")
    .update(patch)
    .eq("id", id)
    .or(editable)
    .select("kind, expected, unsure_at")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Exemple déjà étiqueté" };
  // Pas de revalidatePath : la section garde l'état renvoyé ici, le compteur suit au prochain chargement
  return { ok: true, answer: answerOf(data as { kind: "xlink" | "notation"; expected: number | null; unsure_at: string | null }) };
}
