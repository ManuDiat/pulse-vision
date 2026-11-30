import "server-only";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { db } from "@/lib/supabase";
import { safeHref } from "@/lib/url";

/**
 * Archive froide (migration 0055, collector/archive.ts) : un fichier JSON gzip par jour (UTC) et par génération
 * dans les Releases du dépôt privé ManuDiat/pulse-vision-archives. Le fichier lu est celui que archive_days
 * désigne (dernière génération vérifiée). Lecture avec ARCHIVE_TOKEN (variable d'environnement Vercel,
 * jeton en lecture seule). À n'appeler qu'après vérification de la session.
 */
const REPO = process.env.ARCHIVE_REPO ?? "ManuDiat/pulse-vision-archives";
const API = "https://api.github.com";
/** Fichier compressé au-delà duquel on ne télécharge pas */
const MAX_GZ_BYTES = 80 * 1024 * 1024;
/** Fichier décompressé au-delà duquel on renonce */
const MAX_JSON_BYTES = 400 * 1024 * 1024;
/** Petit cache serveur : quelques jours relus, quelques minutes */
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX = 6;

const gunzipAsync = promisify(gunzip);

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
  | { ok: true; day: string; generation: number; exportedAt: string; news: ArchivedNews[] }
  | { ok: false; reason: "not_configured" | "not_archived" | "repo_unreachable" | "missing" | "failed"; message: string };

type RawSource = { name: string; kind: string; reliability?: number } | null;
type RawMention = { source?: RawSource };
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
type RawFile = { format?: string; version?: number; day?: string; generation?: number; exported_at?: string; clusters?: RawCluster[] };

const cache = new Map<string, { at: number; value: ArchiveDayResult }>();

const gh = (token: string, accept = "application/vnd.github+json") => ({
  headers: { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "pulse-vision-site" },
  cache: "no-store" as const,
  signal: AbortSignal.timeout(30_000),
});

/** Liste légère des news d'un fichier d'archive (article principal : la rédaction la plus fiable, pas un post X) */
function digest(f: RawFile): ArchivedNews[] {
  return (f.clusters ?? [])
    .map((c) => {
      const outlets = new Set<string>();
      let best: { url: string | null; rank: number } | null = null;
      for (const a of c.articles ?? []) {
        for (const m of a.mentions ?? []) {
          const s = m.source;
          if (!s) continue;
          if (s.kind !== "x") outlets.add(s.kind === "rss" && a.origin_host ? a.origin_name || s.name : s.name);
          const rank = (s.kind === "x" && !c.x_only ? 0 : 1000) + (s.reliability ?? 0);
          if (!best || rank > best.rank) best = { url: a.url ?? null, rank };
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

async function read(day: string): Promise<ArchiveDayResult> {
  const token = process.env.ARCHIVE_TOKEN?.trim();
  if (!token) return { ok: false, reason: "not_configured", message: "Archive froide non configurée (variable ARCHIVE_TOKEN absente sur Vercel)." };

  const { data: row, error } = await db().from("archive_days").select("asset_name, release_tag, generation").eq("day", day).maybeSingle();
  if (error) return { ok: false, reason: "failed", message: "Lecture de la liste des jours archivés impossible." };
  if (!row) return { ok: false, reason: "not_archived", message: "Ce jour n'est pas (encore) dans l'archive froide." };
  const { asset_name: name, release_tag: tag, generation } = row as { asset_name: string; release_tag: string; generation: number };

  const rel = await fetch(`${API}/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`, gh(token));
  if (rel.status === 404 || rel.status === 401 || rel.status === 403) {
    // Release absente, ou dépôt invisible pour ce jeton ? On regarde le dépôt lui-même
    const repo = await fetch(`${API}/repos/${REPO}`, gh(token));
    if (!repo.ok)
      return { ok: false, reason: "repo_unreachable", message: `Dépôt d'archives inaccessible avec ARCHIVE_TOKEN (GitHub ${repo.status}) : jeton expiré ou sans accès au dépôt.` };
    return { ok: false, reason: "missing", message: `La release ${tag} est absente du dépôt d'archives, alors que ce jour est noté archivé.` };
  }
  if (!rel.ok) return { ok: false, reason: "failed", message: `Archive illisible (GitHub ${rel.status}).` };
  const { id } = (await rel.json()) as { id: number };

  let asset: { id: number; name: string; size: number } | undefined;
  for (let page = 1; !asset; page++) {
    const list = await fetch(`${API}/repos/${REPO}/releases/${id}/assets?per_page=100&page=${page}`, gh(token));
    if (!list.ok) return { ok: false, reason: "failed", message: `Archive illisible (GitHub ${list.status}).` };
    const part = (await list.json()) as { id: number; name: string; size: number }[];
    asset = part.find((a) => a.name === name);
    if (part.length < 100) break;
  }
  if (!asset) return { ok: false, reason: "missing", message: `Le fichier ${name} est absent de la release ${tag}.` };
  if (asset.size > MAX_GZ_BYTES) return { ok: false, reason: "failed", message: `Fichier trop gros pour être affiché ici (${Math.round(asset.size / 1024 / 1024)} Mo).` };

  // Le contenu est servi par une redirection : fetch ne renvoie pas le jeton à l'autre domaine
  const file = await fetch(`${API}/repos/${REPO}/releases/assets/${asset.id}`, gh(token, "application/octet-stream"));
  if (!file.ok) return { ok: false, reason: "failed", message: `Téléchargement impossible (GitHub ${file.status}).` };
  const gz = Buffer.from(await file.arrayBuffer());
  if (gz.length > MAX_GZ_BYTES) return { ok: false, reason: "failed", message: "Fichier trop gros pour être affiché ici." };
  const raw = await gunzipAsync(gz, { maxOutputLength: MAX_JSON_BYTES });
  const f = JSON.parse(raw.toString("utf8")) as RawFile;
  if (f.format !== "pulse-vision-archive" || f.version !== 1 || f.day !== day || !Array.isArray(f.clusters)) {
    return { ok: false, reason: "failed", message: "Fichier d'archive mal formé." };
  }
  return { ok: true, day, generation: f.generation ?? generation, exportedAt: f.exported_at ?? "", news: digest(f) };
}

/** Lit un jour de l'archive froide. Ne lève jamais : renvoie la raison d'un échec. Session à vérifier avant. */
export async function readArchiveDay(day: string): Promise<ArchiveDayResult> {
  if (!isDay(day)) return { ok: false, reason: "not_archived", message: "Date invalide." };
  const hit = cache.get(day);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  let value: ArchiveDayResult;
  try {
    value = await read(day);
  } catch (e) {
    value = { ok: false, reason: "failed", message: `Archive illisible : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) };
  }
  if (value.ok) {
    cache.delete(day);
    cache.set(day, { at: Date.now(), value });
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  }
  return value;
}
