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


/** Historique des avis d'une vue, le plus récent en premier (il fait foi). */
async function loadViewRatings(slug: string): Promise<RatingEntry[]> {
  await requireAuth();
  if (typeof slug !== "string" || !viewBySlug.get(slug)) return [];
  const { data, error } = await db()
    .from("view_ratings")
    .select("rating, note, created_at")
    .eq("view", slug)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { rating: ViewRating; note: string | null; created_at: string }[]).map((r) => ({ rating: r.rating, note: r.note, at: r.created_at }));
}

/** Nouvel avis sur une vue : ajouté à l'historique, il devient l'avis en cours. */
export async function rateView(slug: string, rating: string, note: string): Promise<{ ok: true; history: RatingEntry[] } | { ok: false; error: string }> {
  await requireAuth();
  if (typeof slug !== "string" || !viewBySlug.get(slug)?.ready) return { ok: false, error: "Vue inconnue" };
  if (!isRating(rating)) return { ok: false, error: "Avis inconnu" };
  const text = typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  const { error } = await db().from("view_ratings").insert({ view: slug, rating, note: text || null });
  if (error) {
    console.error(`view_ratings(${slug}) : ${error.message}`);
    return { ok: false, error: "Avis non enregistré, réessaie" };
  }
  return { ok: true, history: await loadViewRatings(slug) };
}
