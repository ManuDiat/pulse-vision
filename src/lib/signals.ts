import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, type Cluster } from "@/components/NewsCard";
import { loadFull } from "@/lib/tiers";
import { cachedRpc } from "@/lib/cached";

/**
 * Idée 18, signaux précoces (maquette validée le 29/11) : les news où un compte X ou un site a parlé avant
 * toutes les rédactions, avec le bilan de cet émetteur sur 30 jours (migration 0046, calculé à chaque collecte) :
 * la part de ses annonces en avance reprises ensuite par une rédaction en 72 h. Aucun appel IA. Un bilan ne
 * s'affiche qu'à partir de MIN_TRACKED annonces jugées (72 h d'observation finies).
 */
export const MIN_TRACKED = 5;
/** Taux à partir duquel un émetteur est « souvent repris » ; en dessous de WEAK, ses annonces sont grisées */
export const STRONG = 0.4;
export const WEAK = 0.2;

export type Track = { emitter: string; label: string; isX: boolean; tracked: number; confirmed: number; leadHours: number | null };
export type Signal = Track & { c: Cluster; title: string; at: number; picked: number; tone: "fort" | "moyen" | "faible" };

type SignalRow = {
  cluster_id: number;
  emitter: string;
  label: string;
  t: string;
  tracked: number;
  confirmed: number;
  rate: number;
  lead_hours: number | null;
  picked: number;
  total: number;
  fresh: number;
};

/** « X · Sam Altman » devient « Sam Altman » */
export const cleanLabel = (label: string) => label.replace(/^X\s*·\s*/u, "");
export const ratio = (t: Pick<Track, "tracked" | "confirmed">) => (t.tracked ? t.confirmed / t.tracked : 0);
/** « 7 fois sur 10 » : arrondi au dixième le plus proche */
export const onTen = (t: Pick<Track, "tracked" | "confirmed">) => Math.round(ratio(t) * 10);
export const toneOf = (t: Pick<Track, "tracked" | "confirmed">): Signal["tone"] => (ratio(t) >= STRONG ? "fort" : ratio(t) < WEAK ? "faible" : "moyen");

/** « 6 h », « 40 min », « 2 jours » */
export function hoursLabel(h: number | null): string {
  if (h == null) return "–";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} jours`;
}

/**
 * Signaux des `hours` dernières heures (72 au plus), une ligne par news (l'émetteur au meilleur bilan), déjà triés
 * et limités par la base (early_signals) : seules les news affichées sont chargées en entier. `total` et `fresh`
 * comptent toutes les news de la période. Les news masquées (promo, spam, vide), écartées (« Pas pour moi ») ou
 * pas encore traduites sont retirées de l'affichage.
 */
/** Signaux de l'Accueil (3 affichés, émetteurs rarement repris écartés) : partagés avec le préchauffage */
export const ACCUEIL_SIGNALS = { hours: 24, limit: 3, minRate: WEAK };

/** Paramètres de early_signals : les mêmes pour la page et pour le préchauffage (même clé de cache) */
export function signalArgs(hours: number, opts: { limit: number; minRate?: number }) {
  return {
    p_hours: Math.min(72, Math.max(1, Math.round(hours))),
    p_min_tracked: MIN_TRACKED,
    p_strong: STRONG,
    p_weak: WEAK,
    p_min_rate: opts.minRate ?? 0,
    // Un peu de marge pour les news retirées à l'affichage
    p_limit: Math.min(200, opts.limit + 10),
  };
}

export async function loadSignals(
  supabase: SupabaseClient,
  hours: number,
  opts: { limit: number; minRate?: number },
): Promise<{ signals: Signal[]; total: number; fresh: number; error: string | null }> {
  // Calcul lent (≈ 2 s) et le même pour tout le monde : gardé 10 minutes (src/lib/cached.ts)
  const { data, error } = await cachedRpc<SignalRow[]>("early_signals", signalArgs(hours, opts), { long: true });
  if (error) return { signals: [], total: 0, fresh: 0, error: error.message };
  const rows = (data ?? []) as SignalRow[];
  const { byId, error: fullError } = await loadFull(supabase, rows.map((r) => r.cluster_id));
  if (fullError) return { signals: [], total: 0, fresh: 0, error: fullError.message };
  const signals: Signal[] = [];
  for (const r of rows) {
    const c = byId.get(r.cluster_id);
    if (!c || c.ai_hidden || c.verdict === -1) continue;
    const d = describe(c);
    if (d.awaitingTranslation) continue;
    const track = { tracked: r.tracked, confirmed: r.confirmed };
    signals.push({
      c,
      title: d.title,
      emitter: r.emitter,
      label: cleanLabel(r.label),
      isX: r.emitter.startsWith("x:"),
      ...track,
      leadHours: r.lead_hours,
      at: Date.parse(r.t),
      picked: r.picked,
      tone: toneOf(track),
    });
    if (signals.length >= opts.limit) break;
  }
  return { signals, total: rows[0]?.total ?? 0, fresh: rows[0]?.fresh ?? 0, error: null };
}

/** Bilan des émetteurs jugés sur au moins MIN_TRACKED événements, les plus souvent repris d'abord (tri en base) */
export async function loadTracks(supabase: SupabaseClient, limit: number): Promise<{ tracks: Track[]; total: number; updatedAt: string | null; error: string | null }> {
  const { data, error, count } = await supabase
    .from("source_track")
    .select("emitter, label, tracked, confirmed, lead_hours, updated_at", { count: "exact" })
    .gte("tracked", MIN_TRACKED)
    .order("rate", { ascending: false })
    .order("tracked", { ascending: false })
    .order("emitter")
    .limit(limit);
  if (error) return { tracks: [], total: 0, updatedAt: null, error: error.message };
  const rows = (data ?? []) as { emitter: string; label: string; tracked: number; confirmed: number; lead_hours: number | null; updated_at: string }[];
  const tracks = rows.map((r) => ({ emitter: r.emitter, label: cleanLabel(r.label), isX: r.emitter.startsWith("x:"), tracked: r.tracked, confirmed: r.confirmed, leadHours: r.lead_hours }));
  return { tracks, total: count ?? tracks.length, updatedAt: rows[0]?.updated_at ?? null, error: null };
}
