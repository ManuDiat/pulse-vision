import "server-only";
import { db } from "@/lib/supabase";

export type WeekPoint = { week: string; n: number; partial: boolean };
export type Mover = {
  dimension: "topic" | "category";
  key: string;
  label: string;
  n: number;
  /** Moyenne des semaines complètes précédentes (jusqu'à 4) */
  avg: number;
  delta: number;
};
export type Trends = {
  /** Dernière semaine terminée, lundi au format AAAA-MM-JJ, ou null s'il n'y en a pas encore */
  lastWeek: string | null;
  lastPartial: boolean;
  up: Mover[];
  down: Mover[];
  /** false tant qu'il manque l'historique pour comparer (deux semaines complètes avant la dernière) */
  ready: boolean;
  /** Date approximative à laquelle les tendances seront disponibles, si pas encore prêtes */
  readyFrom: string | null;
};

const BASELINE_WEEKS = 4;
const MIN_BASELINE = 2;
const MIN_DELTA = 3;
const MAX_MOVERS = 3;

type Row = { week_start: string; dimension: string; dimension_key: string; label: string; n: number; coverage: string };

const mondayDubai = (t: number) => {
  const d = new Date(t + 4 * 3600_000);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
};
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** « En hausse / en baisse » : la dernière semaine terminée comparée à la moyenne des précédentes. */
export async function getTrends(): Promise<Trends> {
  const supabase = db();
  const since = addDays(mondayDubai(Date.now()), -7 * (BASELINE_WEEKS + 1));
  const [{ data, error }, { data: firstRun }] = await Promise.all([
    supabase
      .from("weekly_counts")
      .select("week_start, dimension, dimension_key, label, n, coverage")
      .gte("week_start", since)
      .in("dimension", ["topic", "category"])
      .order("week_start"),
    supabase.from("runs").select("started_at").eq("kind", "collect").order("id").limit(1).maybeSingle(),
  ]);
  const rows = error ? [] : ((data ?? []) as Row[]);
  const weeks = [...new Set(rows.map((r) => r.week_start))].sort();
  const lastWeek = weeks.at(-1) ?? null;

  // Première semaine complète possible : le lundi qui suit la toute première collecte
  const firstMonday = firstRun?.started_at ? addDays(mondayDubai(new Date(firstRun.started_at).getTime()), 7) : null;
  const readyFrom = firstMonday ? addDays(firstMonday, 7 * (MIN_BASELINE + 1)) : null;

  const series = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.dimension}:${r.dimension_key}`;
    series.set(k, [...(series.get(k) ?? []), r]);
  }

  const movers: Mover[] = [];
  let ready = false;
  for (const list of series.values()) {
    const last = list.find((r) => r.week_start === lastWeek);
    if (!last) continue;
    const base = list.filter((r) => r.week_start < lastWeek! && r.coverage === "complete").slice(-BASELINE_WEEKS);
    if (base.length < MIN_BASELINE) continue;
    ready = true;
    const avg = base.reduce((s, r) => s + r.n, 0) / base.length;
    const delta = last.n - avg;
    if (Math.abs(delta) < MIN_DELTA) continue;
    movers.push({ dimension: last.dimension as Mover["dimension"], key: last.dimension_key, label: last.label, n: last.n, avg, delta });
  }
  const lastPartial = rows.some((r) => r.week_start === lastWeek && r.coverage !== "complete");
  return {
    lastWeek,
    lastPartial,
    ready,
    readyFrom: ready ? null : readyFrom,
    up: movers.filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, MAX_MOVERS),
    down: movers.filter((m) => m.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, MAX_MOVERS),
  };
}

/** Les 12 dernières semaines terminées d'un sujet ou d'un thème, pour la petite courbe. */
export async function getSeries(dimension: "topic" | "category", key: string, weeks = 12): Promise<WeekPoint[]> {
  const since = addDays(mondayDubai(Date.now()), -7 * weeks);
  const { data, error } = await db()
    .from("weekly_counts")
    .select("week_start, n, coverage")
    .eq("dimension", dimension)
    .eq("dimension_key", key)
    .gte("week_start", since)
    .order("week_start");
  if (error) return [];
  return (data ?? []).map((r) => ({ week: r.week_start as string, n: r.n as number, partial: r.coverage !== "complete" }));
}

export const formatWeek = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "long" });
