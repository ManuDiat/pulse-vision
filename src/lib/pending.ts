/**
 * News en attente de tri (choix d'Emmanuel, 1er décembre) : la notation ne passe plus que toutes les 4 h, et les
 * fenêtres courtes du Briefing et du Fil restaient vides. Les news pas encore notées s'affichent donc en version
 * brute (titre et extrait de l'article de presse, jamais d'un post X), sans aucun appel IA. Une news d'une source
 * étrangère pas encore traduite reste cachée (jamais de texte d'origine) : elle est seulement comptée.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, type Cluster } from "@/components/NewsCard";
import { nextNotationAt } from "@/components/statut/model";
import { loadFull } from "@/lib/tiers";

/** News chargées en entier au plus (les plus reprises d'abord) : le reste est dans le fil, tri Récent */
export const PENDING_LOAD = 30;

/** Ligne légère d'une news : assez pour savoir si elle attend son tri et la classer */
type PendingLight = { id: number; popularity: number; first_at: string; scored_at: string | null; kind?: string | null };

export type Pending = {
  /** News affichables, les plus reprises puis les plus récentes d'abord */
  items: Cluster[];
  /** Nombre total de news en attente dans la fenêtre */
  total: number;
  /** Parmi les news chargées, celles d'une source étrangère pas encore traduite (cachées) */
  foreign: number;
  /** Départ du prochain tri (ms) */
  next: number;
  error: { message: string } | null;
};

/** Les news pas encore notées d'une fenêtre, chargées en entier pour les cartes */
export async function loadPending(supabase: SupabaseClient, light: PendingLight[], max = PENDING_LOAD): Promise<Pending> {
  const next = nextNotationAt(Date.now());
  const waiting = light
    .filter((c) => !c.scored_at && c.kind !== "depot")
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || Date.parse(b.first_at) - Date.parse(a.first_at) || b.id - a.id);
  if (!waiting.length) return { items: [], total: 0, foreign: 0, next, error: null };
  const ids = waiting.slice(0, max).map((c) => c.id);
  const { byId, error } = await loadFull(supabase, ids);
  if (error) return { items: [], total: waiting.length, foreign: 0, next, error };
  const loaded = ids.map((id) => byId.get(id)).filter((c): c is Cluster => !!c);
  // Notée entre les deux lectures : elle a rejoint les étages, on ne la montre pas deux fois
  const still = loaded.filter((c) => !c.scored_at);
  const items = still.filter((c) => !describe(c).awaitingTranslation);
  return { items, total: waiting.length, foreign: still.length - items.length, next, error: null };
}

/** Nombre de news pas encore notées sur les dernières `hours` heures (mêmes filtres que les vues), 0 si la lecture échoue */
export async function countPending(supabase: SupabaseClient, hours: number, themes: string[] = []): Promise<number> {
  let q = supabase
    .from("clusters")
    .select("id", { count: "exact", head: true })
    .gte("first_at", new Date(Date.now() - hours * 3600_000).toISOString())
    .gt("source_count", 0)
    .eq("x_only", false)
    .is("scored_at", null)
    .or("kind.is.null,kind.neq.depot")
    .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
  if (themes.length === 1) q = q.eq("category", themes[0]);
  else if (themes.length > 1) q = q.in("category", themes);
  const { count, error } = await q;
  return error ? 0 : (count ?? 0);
}
