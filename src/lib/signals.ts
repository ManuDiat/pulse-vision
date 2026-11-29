import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, type Cluster } from "@/components/NewsCard";
import { loadFull } from "@/lib/tiers";

/**
 * Idée 18, signaux précoces (maquette validée le 29/11) : les news où un compte X ou un site a parlé avant
 * toutes les rédactions, avec le bilan de cet émetteur sur 30 jours (migration 0046, calculé à chaque collecte).
 * Aucun appel IA. Un bilan ne s'affiche qu'à partir de MIN_TRACKED news jugées.
 */
export const MIN_TRACKED = 5;
/** Bilan sur 10 à partir duquel un émetteur est « souvent en avance » ; en dessous de WEAK, ses annonces sont grisées */
export const STRONG = 0.4;
export const WEAK = 0.2;

export type Track = { emitter: string; label: string; isX: boolean; tracked: number; confirmed: number; leadHours: number | null };
export type Signal = Track & { c: Cluster; title: string; at: number; picked: number; tone: "fort" | "moyen" | "faible" };

type SignalRow = { cluster_id: number; emitter: string; source_id: number | null; label: string; t: string; tracked: number; confirmed: number; lead_hours: number | null; picked: number };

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
 * Signaux des `hours` dernières heures (72 au plus), une ligne par news : l'émetteur au meilleur bilan.
 * Les news masquées (promo, spam, vide), écartées (« Pas pour moi ») ou pas encore traduites sont retirées.
 */
export async function loadSignals(supabase: SupabaseClient, hours: number): Promise<{ signals: Signal[]; error: string | null }> {
  const { data, error } = await supabase.rpc("early_signals", { p_hours: Math.min(72, Math.max(1, Math.round(hours))), p_min_tracked: MIN_TRACKED });
  if (error) return { signals: [], error: error.message };
  const best = new Map<number, SignalRow>();
  for (const r of (data ?? []) as SignalRow[]) {
    const prev = best.get(r.cluster_id);
    if (!prev || ratio(r) > ratio(prev) || (ratio(r) === ratio(prev) && Date.parse(r.t) < Date.parse(prev.t))) best.set(r.cluster_id, r);
  }
  const { byId, error: fullError } = await loadFull(supabase, [...best.keys()]);
  if (fullError) return { signals: [], error: fullError.message };
  const signals: Signal[] = [];
  for (const r of best.values()) {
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
  }
  // Les émetteurs fiables d'abord, puis les plus récents ; à bilan égal, ceux que la presse n'a pas encore repris
  const rank = { fort: 0, moyen: 1, faible: 2 } as const;
  signals.sort((a, b) => rank[a.tone] - rank[b.tone] || (a.picked > 0 ? 1 : 0) - (b.picked > 0 ? 1 : 0) || ratio(b) - ratio(a) || b.at - a.at);
  return { signals, error: null };
}

/** Bilan des émetteurs jugés sur au moins MIN_TRACKED news, les plus souvent confirmés d'abord */
export async function loadTracks(supabase: SupabaseClient): Promise<{ tracks: Track[]; updatedAt: string | null; error: string | null }> {
  const { data, error } = await supabase
    .from("source_track")
    .select("emitter, label, tracked, confirmed, lead_hours, updated_at")
    .gte("tracked", MIN_TRACKED)
    .limit(2000);
  if (error) return { tracks: [], updatedAt: null, error: error.message };
  const rows = (data ?? []) as { emitter: string; label: string; tracked: number; confirmed: number; lead_hours: number | null; updated_at: string }[];
  const tracks = rows
    .map((r) => ({ emitter: r.emitter, label: cleanLabel(r.label), isX: r.emitter.startsWith("x:"), tracked: r.tracked, confirmed: r.confirmed, leadHours: r.lead_hours }))
    .sort((a, b) => ratio(b) - ratio(a) || b.tracked - a.tracked || a.label.localeCompare(b.label, "fr"));
  return { tracks, updatedAt: rows[0]?.updated_at ?? null, error: null };
}
