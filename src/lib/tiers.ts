/**
 * Étages d'importance, communs au Fil (tri « Importance ») et au Briefing :
 * À la une (news majeures), Pour toi (dans les goûts d'Emmanuel), Notables, puis En bref.
 * On classe d'abord des lignes légères, puis on ne charge en entier que les news affichées.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLUSTER_SELECT, type Cluster } from "@/components/NewsCard";
import { magnitudeOf, magnitudeWeight, type Magnitude } from "@/lib/magnitude";

export const LIGHT_SELECT = "id, relevance, popularity, first_at, scope, consequence, verdict, category, title_fr, dossier_id";
export type LightRow = {
  id: number;
  relevance: number | null;
  popularity: number;
  first_at: string;
  scope: number | null;
  consequence: number | null;
  verdict: number | null;
  category: string | null;
  title_fr: string | null;
  dossier_id: number | null;
};
export type Ranked = LightRow & { m: Magnitude; weight: number; forMe: number; editors: number; followed: boolean };

export type TierLimits = { une: number; pourToi: number; pourToiMinRelevance: number; notables: number; brief: number };
export type Tiers = { une: Cluster[]; pourToi: Cluster[]; notables: Cluster[]; brief: Cluster[]; briefTotal: number; mag: Map<number, Magnitude> };

/** PostgREST : une liste d'ids trop longue dépasse la taille d'une URL, on découpe */
export const chunks = <T,>(xs: T[], n = 250): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/**
 * Tri « Pour moi » : surtout la pertinence, puis la reprise et la fraîcheur (demi-vie 6 h).
 * Une news pas encore notée reçoit une pertinence neutre pour ne pas disparaître.
 */
export function forMeScore(c: { relevance: number | null; popularity: number; first_at: string }): number {
  const ageHours = Math.max(0, (Date.now() - new Date(c.first_at).getTime()) / 3600_000);
  const fresh = 100 * 0.5 ** (ageHours / 6);
  return 0.6 * (c.relevance ?? 60) + 0.25 * c.popularity + 0.15 * fresh;
}

/** Ajoute l'ampleur, le poids et le score « Pour moi » à des lignes légères */
export async function rankRows(supabase: SupabaseClient, light: LightRow[]): Promise<{ rows: Ranked[]; error: { message: string } | null }> {
  const ids = light.map((c) => c.id);
  const editors = new Map<number, number>();
  const followed = new Set<number>();
  // Une lecture ratée ne doit pas passer pour « aucune rédaction » : on renvoie l'erreur
  const aux = await Promise.all(
    chunks(ids).flatMap((part) => [
      supabase
        .from("cluster_editors")
        .select("cluster_id, editors")
        .in("cluster_id", part)
        .then(({ data, error }) => {
          for (const r of (data ?? []) as { cluster_id: number; editors: number }[]) editors.set(r.cluster_id, r.editors);
          return error;
        }),
      supabase
        .from("cluster_topics")
        .select("cluster_id")
        .in("cluster_id", part)
        .then(({ data, error }) => {
          for (const r of (data ?? []) as { cluster_id: number }[]) followed.add(r.cluster_id);
          return error;
        }),
    ]),
  );
  const error = aux.find(Boolean) ?? null;
  if (error) return { rows: [], error };
  const rows = light.map((c) => {
    const ed = editors.get(c.id) ?? 0;
    return {
      ...c,
      editors: ed,
      followed: followed.has(c.id),
      m: magnitudeOf(c.scope, c.consequence, ed),
      weight: magnitudeWeight(c.scope, c.consequence, ed),
      forMe: forMeScore(c),
    };
  });
  return { rows, error: null };
}

/** Charge en entier les news demandées, dans l'ordre donné */
export async function loadFull(supabase: SupabaseClient, ids: number[]): Promise<{ byId: Map<number, Cluster>; error: { message: string } | null }> {
  const byId = new Map<number, Cluster>();
  for (const part of chunks(ids, 120)) {
    const r = await supabase.from("clusters").select(CLUSTER_SELECT).in("id", part);
    if (r.error) return { byId, error: r.error };
    for (const c of (r.data ?? []) as unknown as Cluster[]) byId.set(c.id, c);
  }
  return { byId, error: null };
}

export const byWeight = (a: Ranked, b: Ranked) => b.weight - a.weight || b.forMe - a.forMe;

/** Répartit des news classées en étages, puis charge celles qui seront affichées */
export async function buildTiers(supabase: SupabaseClient, rows: Ranked[], lim: TierLimits): Promise<{ tiers: Tiers | null; error: { message: string } | null }> {
  const taken = new Set<number>();
  const take = (xs: Ranked[], max: number) => {
    const out = xs.filter((c) => !taken.has(c.id)).slice(0, max);
    for (const c of out) taken.add(c.id);
    return out.map((c) => c.id);
  };
  const une = take(rows.filter((c) => c.m === "majeure").sort(byWeight), lim.une);
  const pourToi = take(
    rows.filter((c) => c.verdict === 1 || (c.relevance ?? 0) >= lim.pourToiMinRelevance || c.followed).sort((a, b) => b.forMe - a.forMe),
    lim.pourToi,
  );
  const notables = take(rows.filter((c) => c.m !== "mineure").sort(byWeight), lim.notables);
  const rest = rows.filter((c) => !taken.has(c.id)).sort((a, b) => b.first_at.localeCompare(a.first_at));
  const briefIds = rest.slice(0, lim.brief).map((c) => c.id);
  const { byId, error } = await loadFull(supabase, [...une, ...pourToi, ...notables, ...briefIds]);
  if (error) return { tiers: null, error };
  const get = (xs: number[]) => xs.map((id) => byId.get(id)).filter((c): c is Cluster => !!c);
  const mag = new Map(rows.map((c) => [c.id, c.m]));
  return { tiers: { une: get(une), pourToi: get(pourToi), notables: get(notables), brief: get(briefIds), briefTotal: rest.length, mag }, error: null };
}

/**
 * Lit toutes les lignes d'une requête par pages de 1000 (plafond de lignes de Supabase),
 * dans un ordre stable fourni par l'appelant, jusqu'à `max` lignes.
 */
export async function fetchPaged<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  max = 6000,
  size = 1000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; from < max; from += size) {
    const { data, error } = await page(from, Math.min(from + size, max) - 1);
    if (error) return { data: out, error };
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < size) break;
  }
  return { data: out, error: null };
}
