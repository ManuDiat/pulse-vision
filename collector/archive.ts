// Archive froide (décision d'Emmanuel du 30/11 : « 30 jours complets + mémoire longue + archive froide »).
//
// Chaque jour J (UTC, par clusters.first_at) de plus de 30 jours, pas encore dans archive_days, est exporté en
// JSON gzip (news, articles avec texte complet, mentions, posts X, sujets, empreintes) et téléversé comme asset
// d'une Release du dépôt privé ManuDiat/pulse-vision-archives : une release par mois (tag mois-YYYY-MM),
// un asset par jour (jour-YYYY-MM-DD.json.gz). L'asset est ensuite retéléchargé, décompressé et recompté ;
// seulement si tout concorde, archive_commit_day (migration 0055) recompte en base, écrit les fiches de mémoire
// longue (news_memory) et les compteurs (daily_counts_long), puis marque le jour vérifié. La purge (prune)
// n'efface au-delà de 30 jours que les news d'un jour vérifié.
//
// Usage : npx tsx archive.ts               (lancé chaque jour par .github/workflows/archive.yml)
//         npx tsx archive.ts --dry-run [--day YYYY-MM-DD] [--out fichier.json.gz]
//           calcule l'export d'un jour (par défaut la veille, UTC) sans rien téléverser ni écrire en base,
//           et affiche sa taille brute et compressée.
// Environnement : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ARCHIVE_TOKEN (jeton fin, Contents read/write sur le dépôt).
import { writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, must } from "./lib/db";
import { ALL_ACTORS } from "../src/lib/actors";

const REPO = process.env.ARCHIVE_REPO ?? "ManuDiat/pulse-vision-archives";
const API = "https://api.github.com";
const UPLOADS = "https://uploads.github.com";
/** Âge minimal d'un jour archivé : le jour J part quand J <= aujourd'hui - 31 (toutes ses news ont plus de 30 jours) */
const MIN_AGE_DAYS = 31;
/** Jours traités au plus par passage (rattrapage progressif après une panne) */
const MAX_DAYS_PER_RUN = 10;
const PAGE = 1000;
const FORMAT = "pulse-vision-archive";
const FORMAT_VERSION = 1;

type Row = Record<string, unknown>;
export type ArchiveFile = {
  format: typeof FORMAT;
  version: number;
  day: string;
  exported_at: string;
  counts: { clusters: number; articles: number; mentions: number; x_posts: number; embeddings: number };
  sources: { id: number; name: string; kind: string; url: string | null }[];
  clusters: (Row & {
    id: number;
    topics: Row[];
    embedding: { model: string | null; dims: number; f16_base64: string } | null;
    articles: (Row & { id: number; mentions: Row[]; x_posts: Row[] })[];
  })[];
};

// ---------------------------------------------------------------------------------------------------------
// Dates

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000));
const dayStart = (day: string) => `${day}T00:00:00Z`;
export const releaseTag = (day: string) => `mois-${day.slice(0, 7)}`;
export const assetName = (day: string) => `jour-${day}.json.gz`;

// ---------------------------------------------------------------------------------------------------------
// Empreintes : halfvec lu en texte « [0.1,-0.2,...] », rangé en float16 petit-boutiste, base64

function toHalf(v: number): number {
  const f32 = new Float32Array([v]);
  const x = new Uint32Array(f32.buffer)[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0); // infini, NaN
  const e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00; // trop grand : infini
  if (e <= 0) {
    if (e < -10) return sign; // trop petit : zéro
    mant |= 0x800000;
    const shift = 14 - e;
    let half = mant >> shift;
    if ((mant >> (shift - 1)) & 1) half += 1; // arrondi
    return sign | half;
  }
  let half = sign | (e << 10) | (mant >> 13);
  if (mant & 0x1000) {
    half += 1; // arrondi au plus proche (le report passe à l'exposant si besoin)
  }
  return half;
}

function halfvecBase64(text: unknown): { dims: number; b64: string } | null {
  if (typeof text !== "string" || !/^\[.*\]$/.test(text.trim())) return null;
  const nums = text.trim().slice(1, -1).split(",").map(Number);
  if (!nums.length || nums.some((n) => !Number.isFinite(n))) return null;
  const buf = Buffer.alloc(nums.length * 2);
  nums.forEach((n, i) => buf.writeUInt16LE(toHalf(n), i * 2));
  return { dims: nums.length, b64: buf.toString("base64") };
}

// ---------------------------------------------------------------------------------------------------------
// Lecture en base

const chunks = <T,>(xs: T[], n = 200): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function paged<T>(what: string, q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must(await q(from, from + PAGE - 1), what) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

async function byIds<T>(supabase: SupabaseClient, table: string, column: string, ids: number[], order: string): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunks(ids)) {
    out.push(...(await paged<T>(table, (f, t) => supabase.from(table).select("*").in(column, part).order(order).range(f, t))));
  }
  return out;
}

/** Export complet d'un jour, tel qu'en base à l'instant snapshot */
export async function exportDay(supabase: SupabaseClient, day: string, snapshot: string): Promise<ArchiveFile> {
  const clusters = await paged<Row>("news du jour", (f, t) =>
    supabase.rpc("archive_export_clusters", { p_day: day, p_snapshot_at: snapshot }).range(f, t),
  );
  const cids = clusters.map((c) => Number(c.id));
  const articles = (await byIds<Row>(supabase, "articles", "cluster_id", cids, "id")).filter(
    (a) => typeof a.first_seen_at === "string" && Date.parse(a.first_seen_at) <= Date.parse(snapshot),
  );
  const aids = articles.map((a) => Number(a.id));
  const [mentions, xPosts, topics, embeddings] = await Promise.all([
    byIds<Row>(supabase, "mentions", "article_id", aids, "id"),
    byIds<Row>(supabase, "x_posts", "article_id", aids, "tweet_id"),
    byIds<Row>(supabase, "cluster_topics", "cluster_id", cids, "topic_id"),
    byIds<Row>(supabase, "cluster_embeddings", "cluster_id", cids, "cluster_id"),
  ]);
  const sourceIds = [...new Set([...mentions, ...xPosts].map((m) => Number(m.source_id)).filter(Number.isInteger))];
  const sources: ArchiveFile["sources"] = [];
  for (const part of chunks(sourceIds)) {
    sources.push(...(must(await supabase.from("sources").select("id, name, kind, url").in("id", part), "sources") as ArchiveFile["sources"]));
  }

  const group = <K extends string>(rows: Row[], key: K) => {
    const m = new Map<number, Row[]>();
    for (const r of rows) {
      const k = Number(r[key]);
      const l = m.get(k);
      if (l) l.push(r);
      else m.set(k, [r]);
    }
    return m;
  };
  const mentionsBy = group(mentions, "article_id");
  const xBy = group(xPosts, "article_id");
  const articlesBy = group(articles, "cluster_id");
  const topicsBy = group(topics, "cluster_id");
  const embBy = new Map(embeddings.map((e) => [Number(e.cluster_id), e]));
  let embCount = 0;

  const out: ArchiveFile["clusters"] = clusters.map((c) => {
    const id = Number(c.id);
    const e = embBy.get(id);
    const h = e ? halfvecBase64(e.embedding) : null;
    if (h) embCount++;
    return {
      ...c,
      id,
      topics: (topicsBy.get(id) ?? []).map(({ cluster_id: _c, ...t }) => t),
      embedding: e && h ? { model: (e.model as string | null) ?? null, dims: h.dims, f16_base64: h.b64 } : null,
      articles: (articlesBy.get(id) ?? []).map((a) => ({
        ...a,
        id: Number(a.id),
        mentions: (mentionsBy.get(Number(a.id)) ?? []).map(({ article_id: _a, ...m }) => m),
        x_posts: (xBy.get(Number(a.id)) ?? []).map(({ article_id: _a, ...x }) => x),
      })),
    };
  });
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    day,
    exported_at: snapshot,
    counts: { clusters: out.length, articles: articles.length, mentions: mentions.length, x_posts: xPosts.length, embeddings: embCount },
    sources,
    clusters: out,
  };
}

/** Nombres recomptés dans un fichier d'archive (pas ceux qu'il déclare) */
function recount(f: ArchiveFile) {
  return { clusters: f.clusters.length, articles: f.clusters.reduce((n, c) => n + c.articles.length, 0) };
}

/** Acteurs de chaque news (src/lib/actors.ts, sur le titre français comme le site) */
function actorsOf(f: ArchiveFile): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of f.clusters) {
    const title = String(c.title_fr || c.title || "");
    const slugs = ALL_ACTORS.filter((a) => a.test(title)).map((a) => a.slug);
    if (slugs.length) out[String(c.id)] = slugs;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// GitHub

type Release = { id: number; tag_name: string };
type Asset = { id: number; name: string; size: number; state: string };

class GitHub {
  constructor(private readonly token: string) {}

  private headers(extra: Record<string, string> = {}) {
    return {
      Authorization: `Bearer ${this.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pulse-vision-archive",
      Accept: "application/vnd.github+json",
      ...extra,
    };
  }

  async call(method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<Response> {
    return fetch(url.startsWith("http") ? url : `${API}${url}`, {
      method,
      headers: this.headers(body !== undefined && !(body instanceof Blob) ? { "Content-Type": "application/json", ...extra } : extra),
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  }

  async json<T>(method: string, url: string, body?: unknown): Promise<T> {
    const r = await this.call(method, url, body);
    if (!r.ok) throw new Error(`GitHub ${method} ${url} : ${r.status} ${(await r.text()).slice(0, 300)}`);
    return (await r.json()) as T;
  }

  /** Accès au dépôt : échoue clairement si le jeton manque de droits */
  async checkRepo() {
    const r = await this.call("GET", `/repos/${REPO}`);
    if (r.status === 401) throw new Error(`ARCHIVE_TOKEN refusé par GitHub (401) : jeton invalide ou expiré.`);
    if (r.status === 403 || r.status === 404)
      throw new Error(`ARCHIVE_TOKEN n'a pas accès au dépôt ${REPO} (${r.status}) : le jeton fin doit cibler ce dépôt avec Contents en lecture/écriture.`);
    if (!r.ok) throw new Error(`Dépôt ${REPO} illisible : ${r.status} ${(await r.text()).slice(0, 200)}`);
    const repo = (await r.json()) as { private: boolean; permissions?: { push?: boolean } };
    if (!repo.private) throw new Error(`Le dépôt ${REPO} est public : archive refusée (il doit rester privé).`);
    if (repo.permissions && repo.permissions.push === false) throw new Error(`ARCHIVE_TOKEN ne peut pas écrire dans ${REPO} (Contents : lecture seule ?).`);
  }

  async release(tag: string, create: boolean): Promise<Release | null> {
    const r = await this.call("GET", `/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`);
    if (r.ok) return (await r.json()) as Release;
    if (r.status !== 404) throw new Error(`Release ${tag} illisible : ${r.status} ${(await r.text()).slice(0, 200)}`);
    if (!create) return null;
    return this.json<Release>("POST", `/repos/${REPO}/releases`, {
      tag_name: tag,
      name: `Archives ${tag.slice(5)}`,
      body: "Archive froide de Pulse Vision : un fichier JSON gzip par jour (UTC), écrit et vérifié par collector/archive.ts.",
      draft: false,
      prerelease: false,
    });
  }

  /** Assets d'une release (une page suffit : 31 jours au plus par mois) */
  async assets(release: Release): Promise<Asset[]> {
    return this.json<Asset[]>("GET", `/repos/${REPO}/releases/${release.id}/assets?per_page=100`);
  }

  async download(asset: Asset): Promise<Buffer> {
    // Le contenu est servi par une redirection : fetch la suit sans renvoyer le jeton à l'autre domaine
    const r = await this.call("GET", `/repos/${REPO}/releases/assets/${asset.id}`, undefined, { Accept: "application/octet-stream" });
    if (!r.ok) throw new Error(`Téléchargement de ${asset.name} : ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }

  async upload(release: Release, name: string, data: Buffer): Promise<Asset> {
    const url = `${UPLOADS}/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`;
    const r = await this.call("POST", url, new Blob([new Uint8Array(data)]), { "Content-Type": "application/gzip" });
    if (!r.ok) throw new Error(`Téléversement de ${name} : ${r.status} ${(await r.text()).slice(0, 300)}`);
    return (await r.json()) as Asset;
  }

  async remove(asset: Asset) {
    const r = await this.call("DELETE", `/repos/${REPO}/releases/assets/${asset.id}`);
    if (!r.ok && r.status !== 404) throw new Error(`Suppression de ${asset.name} : ${r.status}`);
  }
}

function parseArchive(buf: Buffer, day: string): ArchiveFile {
  const f = JSON.parse(gunzipSync(buf).toString("utf8")) as ArchiveFile;
  if (f?.format !== FORMAT || f.day !== day || !Array.isArray(f.clusters) || typeof f.exported_at !== "string") {
    throw new Error(`fichier d'archive du ${day} mal formé`);
  }
  return f;
}

// ---------------------------------------------------------------------------------------------------------
// Passage

async function daysToArchive(supabase: SupabaseClient): Promise<string[]> {
  const last = addDays(isoDay(new Date()), -MIN_AGE_DAYS);
  const first = must(await supabase.from("clusters").select("first_at").order("first_at").limit(1), "première news") as { first_at: string }[];
  if (!first.length) return [];
  const start = first[0].first_at.slice(0, 10);
  if (start > last) return [];
  const done = new Set(
    (must(await supabase.from("archive_days").select("day").not("verified_at", "is", null).gte("day", start), "jours archivés") as { day: string }[]).map((d) => d.day),
  );
  const out: string[] = [];
  for (let d = start; d <= last; d = addDays(d, 1)) if (!done.has(d)) out.push(d);
  return out;
}

async function hasNews(supabase: SupabaseClient, day: string): Promise<boolean> {
  const r = await supabase.from("clusters").select("id", { count: "exact", head: true }).gte("first_at", dayStart(day)).lt("first_at", dayStart(addDays(day, 1)));
  if (r.error) throw new Error(`news du ${day} : ${r.error.message}`);
  return (r.count ?? 0) > 0;
}

/** Enregistre en base un fichier relu, en recomptant à sa photo (archive_commit_day refuse un écart) */
async function commit(supabase: SupabaseClient, f: ArchiveFile, asset: Asset, tag: string) {
  const n = recount(f);
  const res = must(
    await supabase.rpc("archive_commit_day", {
      p_day: f.day,
      p_release_tag: tag,
      p_asset_name: asset.name,
      p_bytes: asset.size,
      p_clusters: n.clusters,
      p_articles: n.articles,
      p_snapshot_at: f.exported_at,
      p_actors: actorsOf(f),
    }),
    `vérification du ${f.day} en base`,
  );
  return res as { clusters: number; articles: number; memory: number };
}

async function archiveDay(supabase: SupabaseClient, gh: GitHub, day: string) {
  const tag = releaseTag(day);
  const name = assetName(day);
  const release = (await gh.release(tag, true))!;
  const existing = (await gh.assets(release)).find((a) => a.name === name);

  // Asset déjà là (passage précédent coupé avant l'écriture en base) : on le garde s'il se vérifie
  if (existing && existing.state === "uploaded") {
    try {
      const f = parseArchive(await gh.download(existing), day);
      const r = await commit(supabase, f, existing, tag);
      console.log(`${day} : asset existant vérifié (${r.clusters} news, ${r.articles} articles, ${r.memory} fiches)`);
      return;
    } catch (e) {
      console.log(`${day} : asset existant non vérifiable (${e instanceof Error ? e.message : e}), refait`);
    }
  }
  if (existing) await gh.remove(existing);

  const snapshot = new Date().toISOString();
  const f = await exportDay(supabase, day, snapshot);
  const raw = Buffer.from(JSON.stringify(f));
  const gz = gzipSync(raw, { level: 9 });
  const asset = await gh.upload(release, name, gz);

  // Relecture : l'asset téléversé doit redonner exactement les mêmes nombres que l'export
  const back = parseArchive(await gh.download(asset), day);
  const want = recount(f);
  const got = recount(back);
  if (got.clusters !== want.clusters || got.articles !== want.articles || back.exported_at !== f.exported_at) {
    throw new Error(`${day} : l'asset relu compte ${got.clusters} news / ${got.articles} articles, l'export ${want.clusters} / ${want.articles}`);
  }
  const r = await commit(supabase, back, asset, tag);
  console.log(`${day} : archivé et vérifié (${r.clusters} news, ${r.articles} articles, ${r.memory} fiches, ${(gz.length / 1024).toFixed(0)} Ko compressés)`);
}

async function dryRun(supabase: SupabaseClient, args: string[]) {
  const i = args.indexOf("--day");
  const day = i >= 0 ? args[i + 1] : addDays(isoDay(new Date()), -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) throw new Error("--day attend une date AAAA-MM-JJ");
  const t0 = Date.now();
  const f = await exportDay(supabase, day, new Date().toISOString());
  const raw = Buffer.from(JSON.stringify(f));
  const gz = gzipSync(raw, { level: 9 });
  const back = parseArchive(gz, day);
  const ok = JSON.stringify(recount(back)) === JSON.stringify(recount(f));
  console.log(`Essai à sec du ${day} (${releaseTag(day)}/${assetName(day)}) en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`  ${JSON.stringify(f.counts)}`);
  console.log(`  acteurs repérés : ${Object.keys(actorsOf(f)).length} news`);
  console.log(`  JSON brut : ${(raw.length / 1024).toFixed(0)} Ko ; gzip : ${(gz.length / 1024).toFixed(0)} Ko (${((100 * gz.length) / raw.length).toFixed(1)} %) ; relu ${ok ? "identique" : "DIFFÉRENT"}`);
  const o = args.indexOf("--out");
  if (o >= 0 && args[o + 1]) {
    writeFileSync(args[o + 1], gz);
    console.log(`  écrit dans ${args[o + 1]}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const supabase = db();
  const token = process.env.ARCHIVE_TOKEN?.trim();

  if (args.includes("--dry-run")) {
    if (token) {
      await new GitHub(token).checkRepo();
      console.log(`Accès au dépôt ${REPO} : OK`);
    }
    await dryRun(supabase, args);
    return;
  }

  if (!token) throw new Error("ARCHIVE_TOKEN manquant : ajoute le secret du dépôt (jeton fin, Contents read/write sur " + REPO + ").");
  const gh = new GitHub(token);
  await gh.checkRepo();
  console.log(`Accès au dépôt ${REPO} : OK`);

  const days = await daysToArchive(supabase);
  let done = 0;
  let empty = 0;
  const failed: string[] = [];
  for (const day of days) {
    if (done + failed.length >= MAX_DAYS_PER_RUN) break;
    if (!(await hasNews(supabase, day))) {
      empty++;
      continue;
    }
    try {
      await archiveDay(supabase, gh, day);
      done++;
    } catch (e) {
      // Un jour en échec n'empêche pas les suivants ; il sera repris au prochain passage
      console.error(`${day} : ÉCHEC ${e instanceof Error ? e.message : e}`);
      failed.push(day);
    }
  }
  if (!done && !failed.length) console.log(`Rien à archiver (jours de plus de 30 jours tous archivés${empty ? `, ${empty} jour(s) sans news` : ""}).`);
  else console.log(`${done} jour(s) archivé(s), ${failed.length} en échec, ${Math.max(0, days.length - done - failed.length - empty)} restant(s).`);
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
