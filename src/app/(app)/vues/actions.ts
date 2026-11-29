"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { viewBySlug } from "@/lib/views";
import { isRating, type RatingEntry, type ViewRating } from "@/lib/viewratings";

/** Compte une ouverture de vue. Appelé par le navigateur une fois la vue affichée (pas lors d'une prélecture). */
export async function countViewOpen(slug: string): Promise<void> {
  await requireAuth();
  if (typeof slug !== "string" || !viewBySlug.get(slug)?.ready) return;
  const { error } = await db().rpc("view_usage_hit", { p_view: slug });
  // Un échec ne bloque rien, mais il doit se voir dans les journaux : sinon une vue resterait à zéro à tort
  if (error) console.error(`view_usage_hit(${slug}) : ${error.message}`);
}


/** Nouvel avis sur une vue : ajouté à l'historique, il devient l'avis en cours. */
export async function rateView(slug: string, rating: string, note: string): Promise<{ ok: true; entry: RatingEntry } | { ok: false; error: string }> {
  await requireAuth();
  if (typeof slug !== "string" || !viewBySlug.get(slug)?.ready) return { ok: false, error: "Vue inconnue" };
  if (!isRating(rating)) return { ok: false, error: "Avis inconnu" };
  const text = typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  // L'avis enregistré revient tel quel : le navigateur l'ajoute en tête de son historique (relecture Codex :
  // relire tout l'historique pouvait échouer après une insertion réussie et pousser à un doublon)
  const { data, error } = await db().from("view_ratings").insert({ view: slug, rating, note: text || null }).select("rating, note, created_at").single();
  if (error || !data) {
    console.error(`view_ratings(${slug}) : ${error?.message ?? "aucune ligne"}`);
    return { ok: false, error: "Avis non enregistré, réessaie" };
  }
  const r = data as { rating: ViewRating; note: string | null; created_at: string };
  return { ok: true, entry: { rating: r.rating, note: r.note, at: r.created_at } };
}
