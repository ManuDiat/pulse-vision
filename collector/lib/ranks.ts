// Photo du classement à chaque collecte (vues « Score à parution » et « Stabilité en tête »).
// Même ordre que le Briefing sur 24 h (src/lib/priority.ts, fonctions pures partagées avec le site), sans le bonus
// appris de la navigation : la photo garde le classement de base, comparable d'une heure à l'autre.
import type { SupabaseClient } from "@supabase/supabase-js";
import { halfLifeFor, priorityOf } from "../../src/lib/priority";

const TOP = 50;
const PERIOD_HOURS = 24;

type Row = { id: number; relevance: number | null; first_at: string; scope: number | null; consequence: number | null; verdict: number | null; press_reliability: number | null };

async function paged<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

/** Classe les news notées des dernières 24 h, garde le top 50 et le premier rang des news classées pour la première fois */
export async function snapshotRanks(supabase: SupabaseClient): Promise<string> {
  const since = new Date(Date.now() - PERIOD_HOURS * 3600_000).toISOString();
  const rows = await paged<Row>((from, to) =>
    supabase
      .from("clusters")
      .select("id, relevance, first_at, scope, consequence, verdict, press_reliability")
      .gte("first_at", since)
      .gt("source_count", 0)
      .eq("x_only", false)
      .not("scored_at", "is", null)
      .or("kind.is.null,kind.neq.depot")
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
      .order("id")
      .range(from, to),
  );
  if (!rows.length) return "aucune news notée sur 24 h";
  const ids = rows.map((r) => r.id);
  const editors = new Map<number, number>();
  const followed = new Set<number>();
  for (let i = 0; i < ids.length; i += 250) {
    const part = ids.slice(i, i + 250);
    const ed = await paged<{ cluster_id: number; editors: number }>((from, to) => supabase.from("cluster_editors").select("cluster_id, editors").in("cluster_id", part).order("cluster_id").range(from, to));
    for (const e of ed) editors.set(e.cluster_id, e.editors);
    const tp = await paged<{ cluster_id: number }>((from, to) => supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to));
    for (const t of tp) followed.add(t.cluster_id);
  }
  const now = Date.now();
  const halfLife = halfLifeFor(PERIOD_HOURS);
  const ranked = rows
    .map((r) => ({
      id: r.id,
      p: priorityOf({ ...r, editors: editors.get(r.id) ?? 0, pressReliability: r.press_reliability, followed: followed.has(r.id) }, halfLife, now),
    }))
    .sort((a, b) => b.p - a.p || b.id - a.id);
  const at = new Date(now).toISOString();
  const top = ranked.slice(0, TOP).map((r, i) => ({ at, cluster_id: r.id, rank: i + 1, priority: Math.round(r.p * 100) / 100 }));
  const { error } = await supabase.from("rank_snapshots").insert(top);
  if (error) throw new Error(error.message);
  // Premier rang : seulement pour les news qui n'en ont pas encore (les autres gardent le leur)
  const first = ranked.map((r, i) => ({ cluster_id: r.id, rank: i + 1, total: ranked.length, at }));
  let added = 0;
  for (let i = 0; i < first.length; i += 500) {
    const { error: e, count } = await supabase.from("cluster_first_rank").upsert(first.slice(i, i + 500), { onConflict: "cluster_id", ignoreDuplicates: true, count: "exact" });
    if (e) throw new Error(e.message);
    added += count ?? 0;
  }
  return `top ${top.length} sur ${ranked.length} news, ${added} premier(s) rang(s)`;
}
