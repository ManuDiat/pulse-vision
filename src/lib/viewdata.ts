/**
 * Données communes aux vues : les news d'une période, classées (ampleur, pertinence, rédactions),
 * avec les noms de leurs dossiers. Les vues chargent ensuite en entier les seules news qu'elles affichent.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIGHT_SELECT, chunks, fetchPaged, rankRows, type LightRow, type Ranked } from "@/lib/tiers";

export const VIEW_PERIODS = { "1h": ["1 h", 1], "4h": ["4 h", 4], "6h": ["6 h", 6], "12h": ["12 h", 12], "24h": ["24 h", 24], "72h": ["3 jours", 72], "7j": ["7 jours", 168] } as const;
export type ViewPeriod = keyof typeof VIEW_PERIODS;

/** Filtres communs à toutes les vues (déjà validés) */
export type ViewBase = { periode?: string; theme?: string; suivi?: string };
/** Lien vers une vue en gardant la période et le thème ; les valeurs sont encodées */
export function viewHref(base: ViewBase, v: string, extra: Record<string, string | number | undefined> = {}): string {
  const qs = new URLSearchParams();
  qs.set("v", v);
  for (const [k, val] of Object.entries({ ...base, ...extra })) if (val !== undefined && val !== "") qs.set(k, String(val));
  return `/vues?${qs.toString()}`;
}

export type ViewRow = Ranked & { kind: string | null; x_views: number | null; x_count: number | null };
export type ViewData = { rows: ViewRow[]; dossiers: Map<number, string>; error: { message: string } | null };

/** `topicId` : ne garder que les news d'un sujet suivi (filtre « Sujet suivi » de la page Vues) */
export async function loadViewData(supabase: SupabaseClient, hours: number, theme: string | null, topicId: number | null = null): Promise<ViewData> {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const { data, error } = await fetchPaged<LightRow & { kind: string | null; scored_at: string | null; x_views: number | null; x_count: number | null }>((from, to) => {
    let q = supabase
      .from("clusters")
      .select(`${LIGHT_SELECT}, kind, scored_at, x_views, x_count${topicId != null ? ", ft:cluster_topics!inner(topic_id)" : ""}`)
      .gte("first_at", since)
      .gt("source_count", 0)
      .eq("x_only", false)
      .not("scored_at", "is", null)
      .or("kind.is.null,kind.neq.depot")
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (theme) q = q.eq("category", theme);
    if (topicId != null) q = q.eq("ft.topic_id", topicId);
    return q.order("first_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  });
  if (error) return { rows: [], dossiers: new Map(), error };
  const usable = data.filter((c) => c.scored_at && c.kind !== "depot");
  const ranked = await rankRows(supabase, usable, hours);
  if (ranked.error) return { rows: [], dossiers: new Map(), error: ranked.error };
  const extra = new Map(usable.map((c) => [c.id, c]));
  const rows = ranked.rows.map((r) => ({ ...r, kind: extra.get(r.id)?.kind ?? null, x_views: extra.get(r.id)?.x_views ?? null, x_count: extra.get(r.id)?.x_count ?? null }));
  const dossiers = new Map<number, string>();
  const ids = [...new Set(rows.map((r) => r.dossier_id).filter((d): d is number => d != null))];
  for (const part of chunks(ids)) {
    const { data: ds } = await supabase.from("dossiers").select("id, title_fr").in("id", part);
    for (const d of (ds ?? []) as { id: number; title_fr: string }[]) dossiers.set(d.id, d.title_fr);
  }
  return { rows, dossiers, error: null };
}
