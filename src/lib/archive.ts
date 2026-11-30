import "server-only";
import { gunzipSync } from "node:zlib";
import { safeHref } from "@/lib/url";

/**
 * Archive froide (migration 0055, collector/archive.ts) : un fichier JSON gzip par jour (UTC) dans les Releases
 * du dépôt privé ManuDiat/pulse-vision-archives, lu avec ARCHIVE_TOKEN (variable d'environnement Vercel).
 */
const REPO = process.env.ARCHIVE_REPO ?? "ManuDiat/pulse-vision-archives";
const API = "https://api.github.com";
/** Fichier décompressé au-delà duquel on renonce (un jour chargé pèse quelques Mo) */
const MAX_BYTES = 60 * 1024 * 1024;

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: string) => DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Une news du jour archivé, ce qu'il faut pour la lister */
export type ArchivedNews = {
  id: number;
  first_at: string | null;
  title: string;
  title_vo: string | null;
  summary: string | null;
  category: string | null;
  relevance: number | null;
  verdict: number | null;
  hidden: boolean;
  url: string | null;
  sources: string[];
};

export type ArchiveDayResult =
  | { ok: true; day: string; exportedAt: string; news: ArchivedNews[] }
  | { ok: false; reason: "not_configured" | "not_found" | "failed"; message: string };

type RawSource = { id: number; name: string; kind: string };
type RawMention = { source_id?: number };
type RawArticle = { id: number; url?: string | null; origin_host?: string | null; origin_name?: string | null; mentions?: RawMention[] };
type RawCluster = {
  id: number;
  first_at?: string | null;
  title?: string | null;
  title_fr?: string | null;
  title_full?: string | null;
  summary_fr?: string | null;
  summary_en?: string | null;
  category?: string | null;
  relevance?: number | null;
  verdict?: number | null;
  ai_hidden?: string | null;
  x_only?: boolean | null;
  articles?: RawArticle[];
};
type RawFile = { format?: string; day?: string; exported_at?: string; sources?: RawSource[]; clusters?: RawCluster[] };

const gh = (token: string, accept = "application/vnd.github+json") => ({
  headers: { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "pulse-vision-site" },
  cache: "no-store" as const,
  signal: AbortSignal.timeout(20_000),
});

/** Liste légère des news d'un fichier d'archive (même choix d'article principal que la carte du site, en plus simple) */
function digest(f: RawFile): ArchivedNews[] {
  const sources = new Map((f.sources ?? []).map((s) => [s.id, s]));
  return (f.clusters ?? [])
    .map((c) => {
      const outlets = new Set<string>();
      let best: { url: string | null; rel: number } | null = null;
      for (const a of c.articles ?? []) {
        for (const m of a.mentions ?? []) {
          const s = m.source_id != null ? sources.get(m.source_id) : undefined;
          if (!s) continue;
          const name = s.kind === "rss" && a.origin_host ? a.origin_name || s.name : s.name;
          if (s.kind !== "x") outlets.add(name);
          const rel = s.kind === "x" && !c.x_only ? 0 : 1;
          if (!best || rel > best.rel) best = { url: a.url ?? null, rel };
        }
      }
      return {
        id: c.id,
        first_at: c.first_at ?? null,
        title: c.title_fr || c.title_full || c.title || "(sans titre)",
        title_vo: c.title_fr ? c.title_full || c.title || null : null,
        summary: c.summary_fr || c.summary_en || null,
        category: c.category ?? null,
        relevance: c.relevance ?? null,
        verdict: c.verdict ?? null,
        hidden: !!c.ai_hidden || c.verdict === -1,
        url: safeHref(best?.url ?? c.articles?.[0]?.url) ?? null,
        sources: [...outlets].slice(0, 8),
      };
    })
    .sort((a, b) => (b.first_at ?? "").localeCompare(a.first_at ?? ""));
}

/** Lit le fichier d'un jour dans le dépôt privé. Ne lève jamais : renvoie la raison d'un échec. */
export async function readArchiveDay(day: string): Promise<ArchiveDayResult> {
  if (!isDay(day)) return { ok: false, reason: "not_found", message: "Date invalide." };
  const token = process.env.ARCHIVE_TOKEN?.trim();
  if (!token) return { ok: false, reason: "not_configured", message: "Archive froide non configurée (variable ARCHIVE_TOKEN absente sur Vercel)." };
  try {
    const tag = `mois-${day.slice(0, 7)}`;
    const name = `jour-${day}.json.gz`;
    const rel = await fetch(`${API}/repos/${REPO}/releases/tags/${tag}`, gh(token));
    if (rel.status === 404) return { ok: false, reason: "not_found", message: "Ce jour n'est pas (encore) dans l'archive froide." };
    if (rel.status === 401 || rel.status === 403) return { ok: false, reason: "failed", message: "ARCHIVE_TOKEN refusé par GitHub (jeton expiré ou sans accès au dépôt)." };
    if (!rel.ok) return { ok: false, reason: "failed", message: `Archive illisible (GitHub ${rel.status}).` };
    const { id } = (await rel.json()) as { id: number };
    const list = await fetch(`${API}/repos/${REPO}/releases/${id}/assets?per_page=100`, gh(token));
    if (!list.ok) return { ok: false, reason: "failed", message: `Archive illisible (GitHub ${list.status}).` };
    const asset = ((await list.json()) as { id: number; name: string; size: number }[]).find((a) => a.name === name);
    if (!asset) return { ok: false, reason: "not_found", message: "Ce jour n'est pas (encore) dans l'archive froide." };
    // Le contenu est servi par une redirection : fetch ne renvoie pas le jeton à l'autre domaine
    const file = await fetch(`${API}/repos/${REPO}/releases/assets/${asset.id}`, gh(token, "application/octet-stream"));
    if (!file.ok) return { ok: false, reason: "failed", message: `Téléchargement impossible (GitHub ${file.status}).` };
    const raw = gunzipSync(Buffer.from(await file.arrayBuffer()), { maxOutputLength: MAX_BYTES });
    const f = JSON.parse(raw.toString("utf8")) as RawFile;
    if (f.format !== "pulse-vision-archive" || f.day !== day || !Array.isArray(f.clusters)) {
      return { ok: false, reason: "failed", message: "Fichier d'archive mal formé." };
    }
    return { ok: true, day, exportedAt: f.exported_at ?? "", news: digest(f) };
  } catch (e) {
    return { ok: false, reason: "failed", message: `Archive illisible : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) };
  }
}
