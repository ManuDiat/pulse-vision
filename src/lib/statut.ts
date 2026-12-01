import "server-only";
import { db } from "./supabase";
import type { FailingSource, StatutData, StatutRun, StepKind } from "./statut-types";

/**
 * Chargeur de la page Statut : lit l'état réel de la chaîne (runs, scoring_runs, sources, clusters) avec la clé service.
 * Aucune IA, aucune écriture. Chaque lecture est isolée : si elle échoue, son morceau vaut null et la page affiche
 * « inconnu » à cet endroit au lieu d'une alerte.
 */

const HOUR = 3600_000;
const WINDOW_HOURS = 48;
/** Détail des sources (lourd) : seulement pour la bande des 24 h et le journal */
const SOURCES_WINDOW_HOURS = 26;
/** Une ligne sans fin plus vieille que ça n'est plus « en cours » mais interrompue */
const RUNNING_MAX_MIN: Partial<Record<StepKind, number>> = { collect: 15, collect_x: 45, embed: 10, notation: 30 };

export type RawRun = {
  id: number;
  kind: string;
  status: string | null;
  started_at: string;
  finished_at: string | null;
  failures?: number | null;
  reportes?: number | null;
  step_errors?: Record<string, string> | null;
  error?: string | null;
  scored?: number | null;
  merged?: number | null;
  done?: number | null;
  links?: number | null;
};
export type RawRunSources = { id: number; sources: Record<string, string> | null };
export type RawNotation = { id: number; started_at: string; finished_at: string | null; cost_usd: number | string | null };
export type RawFailing = { name: string; kind: string; last_error: string | null; consecutive_errors: number | null; last_fetched_at: string | null };

/** Lectures brutes : null quand la lecture a échoué */
export type RawArchiveDay = { day: string; bytes: number | string | null; verified_at: string | null };
export type RawArchiveAttempt = { day: string; at: string | null; rejected_at: string | null; reason: string | null };

export type RawStatut = {
  runs: RawRun[] | null;
  runSources: RawRunSources[] | null;
  notations: RawNotation[] | null;
  activeSources: number | null;
  failing: RawFailing[] | null;
  queue: number | null;
  dbBytes: number | null;
  /** undefined : lecture ratée ; null : aucune ligne */
  archiveDay: RawArchiveDay | null | undefined;
  archiveAttempt: RawArchiveAttempt | null | undefined;
};

const RUN_COLS =
  "id,kind,status,started_at,finished_at,failures:summary->failures,reportes:summary->reportes_temps,step_errors:summary->step_errors,error:summary->>error,scored:summary->scored,merged:summary->merged,done:summary->done,links:summary->links";

const NOTHING: RawStatut = { runs: null, runSources: null, notations: null, activeSources: null, failing: null, queue: null, dbBytes: null, archiveDay: undefined, archiveAttempt: undefined };

export async function loadStatut(): Promise<StatutData> {
  const now = Date.now();
  try {
    return await readAll(now);
  } catch (e) {
    // Base injoignable ou configuration absente : tout est « inconnu », la page reste debout
    console.error("Statut : lecture impossible", e);
    return buildStatut(NOTHING, now);
  }
}

async function readAll(now: number): Promise<StatutData> {
  const since = new Date(now - WINDOW_HOURS * HOUR).toISOString();
  const sinceSources = new Date(now - SOURCES_WINDOW_HOURS * HOUR).toISOString();
  const since72 = new Date(now - 72 * HOUR).toISOString();
  const supabase = db();
  const [runs, runSources, notations, active, failing, queue, size, aDay, aTry] = await Promise.all([
    supabase.from("runs").select(RUN_COLS).gte("started_at", since).order("started_at", { ascending: true }).limit(2000),
    supabase.from("runs").select("id,sources:summary->sources").in("kind", ["collect", "collect_x"]).gte("started_at", sinceSources).limit(200),
    supabase.from("scoring_runs").select("id,started_at,finished_at,cost_usd").eq("label", "notation").gte("started_at", since).order("started_at", { ascending: true }).limit(500),
    supabase.from("sources").select("id", { count: "exact", head: true }).eq("active", true),
    supabase.from("sources").select("name,kind,last_error,consecutive_errors,last_fetched_at").eq("active", true).eq("last_status", "error").order("consecutive_errors", { ascending: false }).limit(50),
    supabase.from("clusters").select("id", { count: "exact", head: true }).is("scored_at", null).gte("first_seen_at", since72),
    supabase.rpc("db_size_bytes"),
    supabase.from("archive_days").select("day,bytes,verified_at").order("verified_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("archive_attempts").select("day,at,rejected_at,reason").order("at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return buildStatut(
    {
      runs: runs.error ? null : ((runs.data ?? []) as unknown as RawRun[]),
      runSources: runSources.error ? null : ((runSources.data ?? []) as unknown as RawRunSources[]),
      notations: notations.error ? null : ((notations.data ?? []) as RawNotation[]),
      activeSources: active.error ? null : active.count,
      failing: failing.error ? null : ((failing.data ?? []) as RawFailing[]),
      queue: queue.error ? null : queue.count,
      dbBytes: size.error ? null : (num(size.data) ?? null),
      archiveDay: aDay.error ? undefined : ((aDay.data as RawArchiveDay | null) ?? null),
      archiveAttempt: aTry.error ? undefined : ((aTry.data as RawArchiveAttempt | null) ?? null),
    },
    now,
  );
}

const KINDS: StepKind[] = ["collect", "collect_x", "embed", "score", "xlink", "regroup"];
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(+v) ? +v : undefined);
const time = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);

/** Lit le compte rendu par source : « N nouveaux / M », « inchangé », « reporté (…) » ou un message d'erreur */
function readSources(map: Record<string, string>) {
  let newItems = 0, seen = 0, deferred = 0;
  const failed: { name: string; message: string }[] = [];
  for (const [name, raw] of Object.entries(map)) {
    const v = String(raw ?? "");
    seen++;
    const m = /^(\d+) nouveaux/.exec(v);
    if (m) newItems += +m[1];
    else if (/^inchang/i.test(v)) continue;
    else if (/^report/i.test(v)) deferred++;
    else failed.push({ name, message: v.replace(/^ERREUR\s*:\s*/i, "").slice(0, 140) });
  }
  return { newItems, seen, deferred, failed };
}

/** Transforme les lectures brutes en données de page. Pur : sert aussi à l'aperçu avec une photo de la base. */
export function buildStatut(raw: RawStatut, now: number): StatutData {
  const sourcesById = new Map<number, Record<string, string>>();
  for (const r of raw.runSources ?? []) if (r.sources && typeof r.sources === "object") sourcesById.set(r.id, r.sources);

  let runs: StatutRun[] | null = null;
  if (raw.runs) {
    runs = [];
    for (const r of raw.runs) {
      const start = time(r.started_at);
      if (!Number.isFinite(start)) continue;
      const endT = time(r.finished_at);
      const end = Number.isFinite(endT) ? endT : null;
      const kind: StepKind = (KINDS as string[]).includes(r.kind) ? (r.kind as StepKind) : "other";
      let status: StatutRun["status"] = r.status === "error" ? "error" : r.status === "partial" ? "partial" : "ok";
      if (end === null) {
        const max = RUNNING_MAX_MIN[kind] ?? 15;
        status = now - start < max * 60_000 ? "running" : "error";
      }
      const run: StatutRun = { id: `r${r.id}`, kind, status, start, end };
      if (kind === "collect") run.secours = null; // déclencheur pas encore enregistré dans runs
      if (end === null && status === "error") run.error = "Passage interrompu : aucune fin enregistrée.";
      if (r.error) run.error = String(r.error).slice(0, 300);
      const steps = r.step_errors && typeof r.step_errors === "object" ? Object.entries(r.step_errors) : [];
      if (steps.length) run.stepErrors = steps.map(([step, message]) => ({ step, message: String(message).slice(0, 300) }));
      if (kind === "collect" || kind === "collect_x") {
        const map = sourcesById.get(r.id);
        if (map) {
          const s = readSources(map);
          run.newItems = s.newItems;
          run.seen = s.seen;
          run.failed = s.failed.slice(0, 3);
          run.failedCount = s.failed.length;
          if (kind === "collect_x") run.deferred = num(r.reportes) ?? s.deferred;
        } else {
          const f = num(r.failures);
          if (f !== undefined) run.failedCount = f;
          if (kind === "collect_x") run.deferred = num(r.reportes);
        }
      }
      if (kind === "score" || kind === "regroup" || kind === "xlink") {
        run.scored = num(r.scored);
        run.merged = num(r.merged);
      }
      if (kind === "embed") {
        run.done = num(r.done);
        run.links = num(r.links);
      }
      runs.push(run);
    }

    // Passages de notation (scoring_runs) : on y rattache les notes enregistrées pendant le passage (lignes score)
    for (const n of raw.notations ?? []) {
      const start = time(n.started_at);
      if (!Number.isFinite(start)) continue;
      const endT = time(n.finished_at);
      const end = Number.isFinite(endT) ? endT : null;
      const status: StatutRun["status"] = end !== null ? "ok" : now - start < (RUNNING_MAX_MIN.notation ?? 30) * 60_000 ? "running" : "error";
      const run: StatutRun = { id: `n${n.id}`, kind: "notation", status, start, end, cost: num(n.cost_usd) };
      if (status === "error") run.error = "Passage de tri interrompu : aucune fin enregistrée.";
      const to = (end ?? now) + 3 * 60_000;
      let scored = 0, merged = 0, any = false;
      for (const r of runs) {
        if ((r.kind === "score" || r.kind === "xlink" || r.kind === "regroup") && !r.attached && r.start >= start - 60_000 && r.start <= to) {
          r.attached = true;
          if (r.kind === "score") {
            any = true;
            scored += r.scored ?? 0;
            merged += r.merged ?? 0;
          } else merged += r.merged ?? 0;
        }
      }
      run.scored = any ? scored : end !== null ? 0 : undefined;
      run.merged = merged;
      runs.push(run);
    }
    runs.sort((a, b) => a.start - b.start);
  }

  const failing: FailingSource[] | null = raw.failing
    ? raw.failing.map((s) => ({
        name: s.name,
        kind: s.kind,
        error: (s.last_error ?? "").slice(0, 140),
        consecutive: s.consecutive_errors ?? 1,
        lastAt: Number.isFinite(time(s.last_fetched_at)) ? time(s.last_fetched_at) : null,
      }))
    : null;

  return {
    generatedAt: now,
    runs,
    reads: {
      runs: raw.runs !== null,
      notations: raw.notations !== null,
      sources: raw.failing !== null && raw.activeSources !== null,
      queue: raw.queue !== null,
      dbSize: raw.dbBytes !== null,
      archive: raw.archiveDay !== undefined && raw.archiveAttempt !== undefined,
    },
    sources: { active: raw.activeSources, failing },
    queue: raw.queue,
    dbSizeMb: raw.dbBytes !== null ? raw.dbBytes / 1_000_000 : null,
    archive:
      raw.archiveDay === undefined || raw.archiveAttempt === undefined
        ? null
        : {
            lastDay: raw.archiveDay?.day ?? null,
            verifiedAt: Number.isFinite(time(raw.archiveDay?.verified_at)) ? time(raw.archiveDay?.verified_at) : null,
            bytes: num(raw.archiveDay?.bytes) ?? null,
            attemptDay: raw.archiveAttempt?.day ?? null,
            attemptAt: Number.isFinite(time(raw.archiveAttempt?.at)) ? time(raw.archiveAttempt?.at) : null,
            attemptRejected: !!raw.archiveAttempt?.rejected_at,
            attemptReason: raw.archiveAttempt?.reason ? String(raw.archiveAttempt.reason).slice(0, 140) : null,
          },
  };
}
