/**
 * Chrono des pages : forme d'une mesure, partagée par le navigateur (PageChrono), l'API (/api/chrono)
 * et la page Statut. Aucune IA, aucune donnée personnelle : une adresse de page et une durée.
 */
/** « server » : écrit par le site lui-même (src/lib/server-chrono.ts), jamais accepté du navigateur */
export type ChronoKind = "load" | "nav" | "server";
export type ChronoEntry = { path: string; detail: string | null; kind: ChronoKind; ms: number };

export const CHRONO_KEEP_DAYS = 14;
/** Au-delà, la mesure n'a pas de sens (onglet en arrière-plan, mise en veille…) */
export const CHRONO_MAX_MS = 120_000;

const PATH = /^\/[a-z0-9/_-]{0,79}$/;
const DETAIL = /^[a-z0-9_-]{1,60}$/;

export function isChronoEntry(e: unknown): e is ChronoEntry {
  if (!e || typeof e !== "object") return false;
  const r = e as Record<string, unknown>;
  return (
    typeof r.path === "string" && PATH.test(r.path) &&
    (r.detail == null || (typeof r.detail === "string" && DETAIL.test(r.detail))) &&
    (r.kind === "load" || r.kind === "nav") &&
    typeof r.ms === "number" && Number.isFinite(r.ms) && r.ms >= 0 && r.ms <= CHRONO_MAX_MS
  );
}

/** La vue ouverte (/vues?v=…) précise la page /vues ; le reste de l'adresse n'est pas gardé */
export function chronoDetail(path: string, search: URLSearchParams): string | null {
  if (path !== "/vues") return null;
  const v = search.get("v");
  return v && DETAIL.test(v) ? v : null;
}

/** Résumé par page pour Statut : médiane et 9 mesures sur 10 (p90), en millisecondes */
export type ChronoRow = { label: string; kind: ChronoKind; n: number; median: number; p90: number; last: number };
export type ChronoSummary = { days: number; rows: ChronoRow[]; navMedian: number | null; loadMedian: number | null; serverMedian: number | null; coldShare: number | null; total: number };

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];

export function summarizeChrono(entries: { path: string; detail: string | null; kind: ChronoKind; ms: number; at: string; cold?: boolean | null }[], days: number): ChronoSummary {
  const groups = new Map<string, { label: string; kind: ChronoKind; ms: number[]; lastAt: string; last: number }>();
  for (const e of entries) {
    const label = e.detail ? `${e.path}?v=${e.detail}` : e.path;
    const key = `${e.kind}|${label}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { label, kind: e.kind, ms: [e.ms], lastAt: e.at, last: e.ms });
    else {
      g.ms.push(e.ms);
      if (e.at > g.lastAt) {
        g.lastAt = e.at;
        g.last = e.ms;
      }
    }
  }
  const rows: ChronoRow[] = [...groups.values()].map((g) => {
    const s = [...g.ms].sort((a, b) => a - b);
    return { label: g.label, kind: g.kind, n: s.length, median: quantile(s, 0.5), p90: quantile(s, 0.9), last: g.last };
  });
  rows.sort((a, b) => b.median - a.median || b.n - a.n);
  const med = (kind: ChronoKind) => {
    const s = entries.filter((e) => e.kind === kind).map((e) => e.ms).sort((a, b) => a - b);
    return s.length ? quantile(s, 0.5) : null;
  };
  const server = entries.filter((e) => e.kind === "server");
  const coldShare = server.length ? server.filter((e) => e.cold).length / server.length : null;
  return { days, rows, navMedian: med("nav"), loadMedian: med("load"), serverMedian: med("server"), coldShare, total: entries.length };
}
