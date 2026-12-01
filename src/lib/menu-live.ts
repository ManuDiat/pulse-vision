import "server-only";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { fetchPaged } from "@/lib/tiers";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";

/**
 * Données du « menu vivant » : nouveautés depuis la visite précédente (fil et sujets suivis),
 * activité des sujets sur 24 h en 6 tranches de 4 h, heure de la dernière collecte.
 * Lu en base, sans IA. Chaque morceau qui échoue est simplement absent du menu.
 */
export type TopicLive = { fresh: number; buckets: number[] };
export type MenuLive = {
  filNew: number | null;
  topics: Record<number, TopicLive>;
  lastCollect: string | null;
};

const H = 3600_000;
const BUCKETS = 6;

export async function getMenuLive(): Promise<MenuLive> {
  const now = Date.now();
  const jar = await cookies();
  const prev = previousVisit(now, jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  // Comme la collecte, on ne remonte pas au-delà de 72 h
  const floor = now - 72 * H;
  const prevIso = prev !== null ? new Date(Math.max(prev, floor)).toISOString() : null;
  const since = new Date(Math.max(floor, Math.min(prev ?? now, now - 24 * H))).toISOString();
  const supabase = db();
  // Mêmes exclusions que le fil par défaut : news sans source, promos et news écartées
  const visible = "verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)";

  const [fil, topicRows, run] = await Promise.all([
    prevIso
      ? supabase
          .from("clusters")
          .select("id", { count: "exact", head: true })
          .gt("first_seen_at", prevIso)
          .gte("first_at", new Date(floor).toISOString())
          .gt("source_count", 0)
          .eq("x_only", false)
          .or(visible)
      : null,
    fetchPaged<{ first_at: string; first_seen_at: string; ft: { topic_id: number }[] }>(
      (from, to) =>
        supabase
          .from("clusters")
          .select("first_at, first_seen_at, ft:cluster_topics!inner(topic_id)")
          .gte("first_seen_at", since)
          .gt("source_count", 0)
          .or(visible)
          .order("id", { ascending: false })
          .range(from, to),
      3000,
    ),
    supabase.from("runs").select("finished_at").eq("kind", "collect").not("finished_at", "is", null).order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const topics: Record<number, TopicLive> = {};
  if (!topicRows.error) {
    const start = now - 24 * H;
    for (const r of topicRows.data) {
      const at = new Date(r.first_at).getTime();
      const isFresh = prev !== null && new Date(r.first_seen_at).getTime() > prev;
      const b = at >= start ? Math.min(BUCKETS - 1, Math.floor((at - start) / ((24 * H) / BUCKETS))) : -1;
      for (const { topic_id } of r.ft ?? []) {
        const t = (topics[topic_id] ??= { fresh: 0, buckets: Array(BUCKETS).fill(0) });
        if (isFresh) t.fresh++;
        if (b >= 0) t.buckets[b]++;
      }
    }
  }

  return {
    filNew: fil && !fil.error ? (fil.count ?? 0) : null,
    topics,
    lastCollect: run.error ? null : ((run.data as { finished_at: string } | null)?.finished_at ?? null),
  };
}
