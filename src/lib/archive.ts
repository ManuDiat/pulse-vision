import "server-only";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { db } from "@/lib/supabase";
import { safeHref } from "@/lib/url";

/**
 * Archive froide (migration 0055, collector/archive.ts) : un fichier JSON gzip par jour (UTC) et par génération
 * dans les Releases du dépôt privé ManuDiat/pulse-vision-archives. Le fichier lu est celui que archive_days
 * désigne (génération et SHA-256 vérifiés à l'archivage), et il est revérifié ici. Lecture avec ARCHIVE_TOKEN
 * (variable d'environnement Vercel, jeton en lecture seule). À n'appeler qu'après vérification de la session.
 */
const REPO = process.env.ARCHIVE_REPO ?? "ManuDiat/pulse-vision-archives";
const API = "https://api.github.com";
/** Fichier compressé au-delà duquel on ne télécharge pas (un jour pèse quelques Mo) */
const MAX_GZ_BYTES = 80 * 1024 * 1024;
/** Fichier décompressé au-delà duquel on renonce */
const MAX_JSON_BYTES = 400 * 1024 * 1024;
/** Petit cache serveur : quelques jours relus, quelques minutes */
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX = 6;
/** Décodages simultanés au plus (mémoire de la fonction) */
const MAX_DECODES = 2;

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
  | { ok: false; reason: "not_configured" | "not_archived" | "access" | "missing" | "too_big" | "invalid" | "failed"; message: string };

type RawSource = { name: string; kind: string; reliability?: number };
type RawArticle = { id: number; url?: string | null; origin_host?: string | null; origin_name?: string | null; mentions?: { source_id?: number }[] };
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
};
type RawFile = {
  format?: string;
  version?: number;
  day?: string;
  generation?: number;
  exported_at?: string;
  sources?: Record<string, RawSource>;
  clusters?: { id: number; doc: string }[];
};

const cache = new Map<string, { at: number; value: ArchiveDayResult }>();
let decoding = 0;

const gh = (token: string, accept = "application/vnd.github+json") => ({
  headers: { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "pulse-vision-site" },
  cache: "no-store" as const,
  signal: AbortSignal.timeout(30_000),
});

const accessError = (status: number): ArchiveDayResult => ({
  ok: false,
  reason: "access",
  message: `Accès refusé par GitHub (${status}) : ARCHIVE_TOKEN expiré, sans accès au dépôt d'archives, ou quota dépassé.`,
});

/** Liste légère des news d'un fichier (article principal : la rédaction la plus fiable, pas un post X ; lien http(s) seulement) */
function digest(f: RawFile): ArchivedNews[] {
  const sources = f.sources ?? {};
  return (f.clusters ?? [])
    .map((fc) => {
      const doc = JSON.parse(fc.doc) as { cluster: RawCluster; articles?: RawArticle[] };
      const c = doc.cluster;
      const outlets = new Set<string>();
      let best: { url: string; rank: number } | null = null;
      for (const a of doc.articles ?? []) {
        const url = safeHref(a.url);
        for (const m of a.mentions ?? []) {
          const s = m.source_id != null ? sources[String(m.source_id)] : undefined;
          if (!s) continue;
          if (s.kind !== "x") outlets.add(s.kind === "rss" && a.origin_host ? a.origin_name || s.name : s.name);
          const rank = (s.kind === "x" && !c.x_only ? 0 : 1000) + (s.reliability ?? 0);
          if (url && (!best || rank > best.rank)) best = { url, rank };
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
        url: best?.url ?? (doc.articles ?? []).map((a) => safeHref(a.url)).find(Boolean) ?? null,
        sources: [...outlets].slice(0, 8),
      };
    })
    .sort((a, b) => (b.first_at ?? "").localeCompare(a.first_at ?? ""));
}

/** Téléchargement en comptant les octets : coupé dès la limite dépassée */
async function download(url: string, token: string): Promise<Buffer | ArchiveDayResult> {
  const res = await fetch(url, gh(token, "application/octet-stream"));
  if (res.status === 401 || res.status === 403 || res.status === 429) return accessError(res.status);
  if (!res.ok || !res.body) return { ok: false, reason: "failed", message: `Téléchargement impossible (GitHub ${res.status}).` };
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_GZ_BYTES) {
      await reader.cancel();
      return { ok: false, reason: "too_big", message: "Fichier trop gros pour être affiché ici." };
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

async function read(day: string, token: string, ref: { asset_name: string; release_tag: string; generation: number; sha256: string }): Promise<ArchiveDayResult> {
  const rel = await fetch(`${API}/repos/${REPO}/releases/tags/${encodeURIComponent(ref.release_tag)}`, gh(token));
  if (rel.status === 401 || rel.status === 403 || rel.status === 429) return accessError(rel.status);
  if (rel.status === 404) {
    // Release absente, ou dépôt invisible pour ce jeton ? On regarde le dépôt lui-même
    const repo = await fetch(`${API}/repos/${REPO}`, gh(token));
    if (!repo.ok) return accessError(repo.status);
    return { ok: false, reason: "missing", message: `La release ${ref.release_tag} est absente du dépôt d'archives, alors que ce jour est noté archivé.` };
  }
  if (!rel.ok) return { ok: false, reason: "failed", message: `Archive illisible (GitHub ${rel.status}).` };
  const { id } = (await rel.json()) as { id: number };

  let asset: { id: number; name: string; size: number } | undefined;
  for (let page = 1; !asset; page++) {
    const list = await fetch(`${API}/repos/${REPO}/releases/${id}/assets?per_page=100&page=${page}`, gh(token));
    if (list.status === 401 || list.status === 403 || list.status === 429) return accessError(list.status);
    if (!list.ok) return { ok: false, reason: "failed", message: `Archive illisible (GitHub ${list.status}).` };
    const part = (await list.json()) as { id: number; name: string; size: number }[];
    asset = part.find((a) => a.name === ref.asset_name);
    if (part.length < 100) break;
  }
  if (!asset) return { ok: false, reason: "missing", message: `Le fichier ${ref.asset_name} est absent de la release ${ref.release_tag}.` };
  if (asset.size > MAX_GZ_BYTES) return { ok: false, reason: "too_big", message: `Fichier trop gros pour être affiché ici (${Math.round(asset.size / 1024 / 1024)} Mo).` };

  if (decoding >= MAX_DECODES) return { ok: false, reason: "failed", message: "Archive déjà en cours de lecture, réessaie dans un instant." };
  decoding++;
  try {
    const gz = await download(`${API}/repos/${REPO}/releases/assets/${asset.id}`, token);
    if (!Buffer.isBuffer(gz)) return gz;
    if (createHash("sha256").update(gz).digest("hex") !== ref.sha256)
      return { ok: false, reason: "invalid", message: "Le fichier d'archive ne correspond pas à celui vérifié (SHA-256)." };
    const raw = await gunzipAsync(gz, { maxOutputLength: MAX_JSON_BYTES });
    const f = JSON.parse(raw.toString("utf8")) as RawFile;
    if (f.format !== "pulse-vision-archive" || f.version !== 2 || f.day !== day || f.generation !== ref.generation || !Array.isArray(f.clusters)) {
      return { ok: false, reason: "invalid", message: "Fichier d'archive mal formé." };
    }
    return { ok: true, day, generation: ref.generation, exportedAt: f.exported_at ?? "", news: digest(f) };
  } finally {
    decoding--;
  }
}

/** Lit un jour de l'archive froide. Ne lève jamais : renvoie la raison d'un échec. Session à vérifier avant. */
export async function readArchiveDay(day: string): Promise<ArchiveDayResult> {
  if (!isDay(day)) return { ok: false, reason: "not_archived", message: "Date invalide." };
  const token = process.env.ARCHIVE_TOKEN?.trim();
  if (!token) return { ok: false, reason: "not_configured", message: "Archive froide non configurée (variable ARCHIVE_TOKEN absente sur Vercel)." };
  try {
    // Le pointeur (génération, SHA-256) est relu à chaque fois, avant le cache : une nouvelle génération s'affiche aussitôt
    const { data: row, error } = await db().from("archive_days").select("asset_name, release_tag, generation, sha256").eq("day", day).maybeSingle();
    if (error) return { ok: false, reason: "failed", message: "Lecture de la liste des jours archivés impossible." };
    if (!row) return { ok: false, reason: "not_archived", message: "Ce jour n'est pas (encore) dans l'archive froide." };
    const ref = row as { asset_name: string; release_tag: string; generation: number; sha256: string };
    const key = `${day}:${ref.generation}:${ref.sha256}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
    const value = await read(day, token, ref);
    if (value.ok) {
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    }
    return value;
  } catch (e) {
    return { ok: false, reason: "failed", message: `Archive illisible : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) };
  }
}
