// Archive froide (décision d'Emmanuel du 30/11 : « 30 jours complets + mémoire longue + archive froide »).
// Principe : aucune perte de données possible. Rien n'est jamais supprimé ici, ni en base ni dans le dépôt.
//
// Chaque jour J (UTC, par clusters.first_at) de plus de 30 jours, pas encore vérifié ou marqué « à réarchiver »
// par prune (archive_days_todo), est exporté par archive_export_page (migration 0055 : données et empreintes
// lues ensemble) en JSON gzip, téléversé comme asset d'une Release du dépôt privé ManuDiat/pulse-vision-archives
// (une release par mois, tag mois-YYYY-MM ; asset jour-YYYY-MM-DD.json.gz, puis .g2, .g3… pour les
// générations suivantes), retéléchargé et vérifié : SHA-256 identique à celui produit, format, effectifs par
// table, md5 de chaque texte. Seulement alors archive_commit_day enregistre le jour, le manifeste par news,
// les fiches de mémoire longue et les compteurs, tous calculés à partir du fichier relu.
//
// Usage : npx tsx archive.ts               (lancé chaque jour par .github/workflows/archive.yml)
//         npx tsx archive.ts --dry-run [--day YYYY-MM-DD] [--out fichier.json.gz]
//           calcule l'export d'un jour (par défaut la veille, UTC) sans rien téléverser ni écrire en base,
//           et affiche sa taille brute et compressée.
// Environnement : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ARCHIVE_TOKEN (jeton fin, Contents read/write sur le dépôt).
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, must } from "./lib/db";
import { isMain } from "./lib/cli";
import { ALL_ACTORS } from "../src/lib/actors";

const REPO = process.env.ARCHIVE_REPO ?? "ManuDiat/pulse-vision-archives";
const API = "https://api.github.com";
const UPLOADS = "https://uploads.github.com";
/** Jours traités au plus par passage (rattrapage progressif après une panne) */
const MAX_DAYS_PER_RUN = 10;
/** News par page d'export */
const PAGE = 200;
/** Limite d'un asset GitHub : 2 Gio ; on s'arrête bien avant */
const MAX_ASSET_BYTES = 1.5 * 1024 ** 3;
/** Générations essayées au plus pour un jour (un asset illisible n'est jamais écrasé : on passe à la suivante) */
const MAX_GENERATIONS = 50;
const FORMAT = "pulse-vision-archive";
const FORMAT_VERSION = 1;

type Row = Record<string, unknown>;
type Source = { id: number; name: string; kind: string; url: string | null; reliability: number; lang: string | null } | null;
type Mention = Row & { id: number; source: Source };
type Article = Row & { id: number; content?: string | null; content_md5: string | null; mentions: Mention[]; x_posts: Row[] };
type Counts = { clusters: number; articles: number; mentions: number; x_posts: number; topics: number; embeddings: number };
export type ArchivedCluster = Row & {
  id: number;
  articles: Article[];
  topics: Row[];
  embedding: { model: string | null; dims: number; f16_base64: string } | null;
  archive: { fingerprint: string; notable: boolean; dossier_title: string | null };
};
export type ArchiveFile = {
  format: typeof FORMAT;
  version: number;
  day: string;
  generation: number;
  exported_at: string;
  counts: Counts;
  clusters: ArchivedCluster[];
};

// ---------------------------------------------------------------------------------------------------------
// Dates et noms

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000));
export const releaseTag = (day: string) => `mois-${day.slice(0, 7)}`;
export const assetName = (day: string, generation: number) => (generation === 1 ? `jour-${day}.json.gz` : `jour-${day}.g${generation}.json.gz`);
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

// ---------------------------------------------------------------------------------------------------------
// Empreintes de sens : halfvec lu en texte « [0.1,-0.2,...] », rangé en float16 petit-boutiste, base64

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
  if (mant & 0x1000) half += 1; // arrondi au plus proche (le report passe à l'exposant si besoin)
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
// Export (une seule fonction SQL : données et empreintes du même instantané, page par page)

type ExportRow = {
  cluster: Row & { id: number };
  articles: Article[];
  topics: Row[];
  embedding: { model: string | null; text: string } | null;
  notable: boolean;
  dossier_title: string | null;
  fingerprint: string;
};

export async function exportDay(supabase: SupabaseClient, day: string, generation: number): Promise<ArchiveFile> {
  const exportedAt = new Date().toISOString();
  const clusters: ArchivedCluster[] = [];
  for (let after = 0; ; ) {
    const rows = must(await supabase.rpc("archive_export_page", { p_day: day, p_after: after, p_limit: PAGE }), `export du ${day}`) as ExportRow[];
    for (const r of rows) {
      const h = r.embedding ? halfvecBase64(r.embedding.text) : null;
      clusters.push({
        ...r.cluster,
        id: Number(r.cluster.id),
        articles: r.articles,
        topics: r.topics,
        embedding: r.embedding && h ? { model: r.embedding.model ?? null, dims: h.dims, f16_base64: h.b64 } : null,
        archive: { fingerprint: r.fingerprint, notable: r.notable, dossier_title: r.dossier_title ?? null },
      });
    }
    if (rows.length < PAGE) break;
    after = Number(rows[rows.length - 1].cluster.id);
  }
  const file: ArchiveFile = { format: FORMAT, version: FORMAT_VERSION, day, generation, exported_at: exportedAt, counts: recount(clusters), clusters };
  checkFile(file, day, generation);
  return file;
}

function recount(clusters: ArchivedCluster[]): Counts {
  const c: Counts = { clusters: clusters.length, articles: 0, mentions: 0, x_posts: 0, topics: 0, embeddings: 0 };
  for (const x of clusters) {
    c.articles += x.articles.length;
    c.topics += x.topics.length;
    if (x.embedding) c.embeddings++;
    for (const a of x.articles) {
      c.mentions += a.mentions.length;
      c.x_posts += a.x_posts.length;
    }
  }
  return c;
}

/** Contrôles internes d'un fichier : format, jour, génération, effectifs par table, empreintes et md5 des textes */
export function checkFile(f: ArchiveFile, day: string, generation: number) {
  if (f?.format !== FORMAT || f.version !== FORMAT_VERSION) throw new Error(`format d'archive inconnu (${f?.format} v${f?.version})`);
  if (f.day !== day || f.generation !== generation) throw new Error(`fichier du ${f.day} g${f.generation}, attendu ${day} g${generation}`);
  if (typeof f.exported_at !== "string" || !Array.isArray(f.clusters)) throw new Error("fichier d'archive mal formé");
  const n = recount(f.clusters);
  for (const k of Object.keys(n) as (keyof Counts)[]) {
    if (n[k] !== f.counts?.[k]) throw new Error(`effectif ${k} : ${n[k]} dans le fichier, ${f.counts?.[k]} déclaré`);
  }
  const ids = new Set<number>();
  for (const c of f.clusters) {
    if (ids.has(c.id)) throw new Error(`news ${c.id} en double`);
    ids.add(c.id);
    if (!/^[0-9a-f]{32}$/.test(c.archive?.fingerprint ?? "")) throw new Error(`news ${c.id} sans empreinte`);
    for (const a of c.articles) {
      const want = a.content == null ? null : md5(a.content);
      if (want !== (a.content_md5 ?? null)) throw new Error(`article ${a.id} : md5 du texte incohérent`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Manifeste, fiches et compteurs : tout vient du fichier relu

const outlet = (a: Article, s: NonNullable<Source>) => (s.kind === "rss" && a.origin_host ? String(a.origin_name || s.name) : s.name);

export function manifestOf(f: ArchiveFile) {
  const manifest: Row[] = [];
  const memory: Row[] = [];
  for (const c of f.clusters) {
    const outlets = new Set<string>();
    let main: { a: Article; s: NonNullable<Source>; rank: number[] } | null = null;
    for (const a of c.articles) {
      for (const m of a.mentions) {
        if (!m.source) continue;
        if (m.source.kind !== "x") outlets.add(outlet(a, m.source));
        // Article principal : comme la carte du site, la rédaction la plus fiable (pas un post X sauf news X seule)
        const rank = [m.source.kind === "x" && !c.x_only ? 1 : 0, -m.source.reliability, a.id];
        if (!main || rank[0] < main.rank[0] || (rank[0] === main.rank[0] && (rank[1] < main.rank[1] || (rank[1] === main.rank[1] && rank[2] < main.rank[2]))))
          main = { a, s: m.source, rank };
      }
    }
    const visible = Number(c.source_count ?? 0) > 0 && (c.verdict === 1 || (c.verdict == null && !c.ai_hidden));
    const title = String(c.title_fr || c.title || "");
    const topics = c.topics.map((t) => Number(t.topic_id));
    const keys: [string, string][] = [];
    if (c.category) keys.push(["theme", String(c.category)]);
    for (const t of topics) keys.push(["sujet", String(t)]);
    for (const a of ALL_ACTORS) if (a.test(title)) keys.push(["acteur", a.slug]);
    for (const o of outlets) keys.push(["media", o]);
    manifest.push({
      id: c.id,
      fp: c.archive.fingerprint,
      articles: Object.fromEntries(c.articles.map((a) => [String(a.id), a.content_md5 ?? null])),
      notable: c.archive.notable,
      keys: { v: visible, n: c.archive.notable, k: keys },
    });
    if (c.archive.notable) {
      memory.push({
        cluster_id: c.id,
        first_at: c.first_at,
        title: c.title_fr || c.title || "(sans titre)",
        title_vo: c.title_full || c.title || null,
        category: c.category ?? null,
        relevance: c.relevance ?? null,
        popularity: c.popularity ?? null,
        scope: c.scope ?? null,
        consequence: c.consequence ?? null,
        source_count: c.source_count ?? null,
        main_url: main?.a.url ?? c.articles[0]?.url ?? null,
        main_source: main ? outlet(main.a, main.s) : null,
        media: [...outlets].sort().slice(0, 10),
        topics,
        dossier_id: c.dossier_id ?? null,
        dossier_title: c.archive.dossier_title,
        verdict: c.verdict ?? null,
      });
    }
  }
  return { manifest, memory };
}

// ---------------------------------------------------------------------------------------------------------
// GitHub

type Release = { id: number; tag_name: string };
type Asset = { id: number; name: string; size: number; state: string; digest?: string | null };

class GitHub {
  constructor(private readonly token: string) {}

  async call(method: string, url: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
    const raw = body instanceof Blob;
    return fetch(url.startsWith("http") ? url : `${API}${url}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "pulse-vision-archive",
        Accept: "application/vnd.github+json",
        ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : raw ? (body as Blob) : JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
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

  async release(tag: string): Promise<Release> {
    const r = await this.call("GET", `/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`);
    if (r.ok) return (await r.json()) as Release;
    if (r.status !== 404) throw new Error(`Release ${tag} illisible : ${r.status} ${(await r.text()).slice(0, 200)}`);
    return this.json<Release>("POST", `/repos/${REPO}/releases`, {
      tag_name: tag,
      name: `Archives ${tag.slice(5)}`,
      body: "Archive froide de Pulse Vision : un fichier JSON gzip par jour (UTC) et par génération, écrit et vérifié par collector/archive.ts. Ne rien supprimer.",
      draft: false,
      prerelease: false,
    });
  }

  /** Tous les assets d'une release, page par page */
  async assets(release: Release): Promise<Asset[]> {
    const out: Asset[] = [];
    for (let page = 1; ; page++) {
      const part = await this.json<Asset[]>("GET", `/repos/${REPO}/releases/${release.id}/assets?per_page=100&page=${page}`);
      out.push(...part);
      if (part.length < 100) return out;
    }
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
}

const parseGz = (buf: Buffer) => JSON.parse(gunzipSync(buf).toString("utf8")) as ArchiveFile;

// ---------------------------------------------------------------------------------------------------------
// Passage

type DayRow = { day: string; generation: number; sha256: string; verified_at: string | null };

async function dayRow(supabase: SupabaseClient, day: string): Promise<DayRow | null> {
  const r = await supabase.from("archive_days").select("day, generation, sha256, verified_at").eq("day", day).maybeSingle();
  if (r.error) throw new Error(`archive_days ${day} : ${r.error.message}`);
  return r.data as DayRow | null;
}

/**
 * Enregistre en base un fichier relu et vérifié. Après une erreur (réseau, délai : issue inconnue), on relit
 * archive_days : si le même fichier y est, c'est fait ; sinon on retente une fois. Jamais de suppression.
 */
async function commit(supabase: SupabaseClient, f: ArchiveFile, asset: Asset, sha: string) {
  const { manifest, memory } = manifestOf(f);
  const args = {
    p_day: f.day,
    p_generation: f.generation,
    p_release_tag: releaseTag(f.day),
    p_asset_name: asset.name,
    p_bytes: asset.size,
    p_sha256: sha,
    p_snapshot_at: f.exported_at,
    p_counts: f.counts,
    p_manifest: manifest,
    p_memory: memory,
  };
  for (let attempt = 1; ; attempt++) {
    try {
      return must(await supabase.rpc("archive_commit_day", args), `enregistrement du ${f.day}`) as { unchanged: boolean; clusters?: number; memory?: number };
    } catch (e) {
      const row = await dayRow(supabase, f.day).catch(() => null);
      if (row?.sha256 === sha && row.verified_at) return { unchanged: true };
      if (attempt >= 2) throw e;
      console.log(`${f.day} : enregistrement à retenter (${e instanceof Error ? e.message : e})`);
    }
  }
}

async function archiveDay(supabase: SupabaseClient, gh: GitHub, day: string, nextGeneration: number) {
  const release = await gh.release(releaseTag(day));
  const existing = new Map((await gh.assets(release)).map((a) => [a.name, a]));

  for (let generation = nextGeneration; generation < nextGeneration + MAX_GENERATIONS; generation++) {
    const name = assetName(day, generation);
    const found = existing.get(name);

    if (found) {
      // Asset d'un passage précédent interrompu avant l'enregistrement : on l'adopte s'il se vérifie,
      // sinon on le laisse tel quel (jamais supprimé) et on passe à la génération suivante
      try {
        if (found.state !== "uploaded") throw new Error(`état ${found.state}`);
        const buf = await gh.download(found);
        const sha = sha256(buf);
        if (found.digest && found.digest !== `sha256:${sha}`) throw new Error("SHA-256 différent de celui annoncé par GitHub");
        const f = parseGz(buf);
        checkFile(f, day, generation);
        const r = await commit(supabase, f, found, sha);
        console.log(`${day} : ${name} existant vérifié et enregistré${r.unchanged ? " (déjà en place)" : ""}`);
        return;
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("enregistrement")) throw e;
        console.log(`${day} : ${name} existant non vérifiable (${e instanceof Error ? e.message : e}), gardé ; génération suivante`);
        continue;
      }
    }

    const f = await exportDay(supabase, day, generation);
    const gz = gzipSync(Buffer.from(JSON.stringify(f)), { level: 9 });
    if (gz.length > MAX_ASSET_BYTES) throw new Error(`${day} : archive de ${(gz.length / 1024 ** 3).toFixed(2)} Gio, au-delà de la limite de 1,5 Gio`);
    const sha = sha256(gz);
    const asset = await gh.upload(release, name, gz);

    // Relecture : octet pour octet le fichier produit, puis contrôles internes
    const back = await gh.download(asset);
    if (sha256(back) !== sha) throw new Error(`${day} : ${name} relu différent du fichier produit (SHA-256)`);
    const f2 = parseGz(back);
    checkFile(f2, day, generation);
    const r = await commit(supabase, f2, asset, sha);
    console.log(
      `${day} : ${name} archivé et vérifié (${f2.counts.clusters} news, ${f2.counts.articles} articles, ${r.memory ?? 0} fiches, ${(gz.length / 1024).toFixed(0)} Ko)`,
    );
    return;
  }
  throw new Error(`${day} : aucune génération utilisable après ${MAX_GENERATIONS} essais`);
}

async function dryRun(supabase: SupabaseClient, args: string[]) {
  const i = args.indexOf("--day");
  const day = i >= 0 ? args[i + 1] : addDays(isoDay(new Date()), -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) throw new Error("--day attend une date AAAA-MM-JJ");
  const t0 = Date.now();
  const f = await exportDay(supabase, day, 1);
  const raw = Buffer.from(JSON.stringify(f));
  const gz = gzipSync(raw, { level: 9 });
  const back = parseGz(gz);
  checkFile(back, day, 1);
  const { manifest, memory } = manifestOf(back);
  console.log(`Essai à sec du ${day} (${releaseTag(day)}/${assetName(day, 1)}) en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`  effectifs : ${JSON.stringify(f.counts)}`);
  console.log(`  manifeste : ${manifest.length} news, ${memory.length} fiches de mémoire longue`);
  console.log(`  JSON brut : ${(raw.length / 1024).toFixed(0)} Ko ; gzip : ${(gz.length / 1024).toFixed(0)} Ko (${((100 * gz.length) / raw.length).toFixed(1)} %) ; SHA-256 ${sha256(gz).slice(0, 16)}…`);
  const o = args.indexOf("--out");
  if (o >= 0 && args[o + 1]) {
    writeFileSync(args[o + 1], gz);
    console.log(`  écrit dans ${args[o + 1]}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const supabase = db();
  if (args.includes("--dry-run")) {
    await dryRun(supabase, args);
    return;
  }

  const token = process.env.ARCHIVE_TOKEN?.trim();
  if (!token) throw new Error("ARCHIVE_TOKEN manquant : ajoute le secret du dépôt (jeton fin, Contents read/write sur " + REPO + ").");
  const gh = new GitHub(token);
  await gh.checkRepo();
  console.log(`Accès au dépôt ${REPO} : OK`);

  const todo = must(await supabase.rpc("archive_days_todo", { p_limit: MAX_DAYS_PER_RUN }), "jours à archiver") as { day: string; next_generation: number }[];
  if (!todo.length) {
    console.log("Rien à archiver.");
    return;
  }
  const failed: string[] = [];
  for (const t of todo) {
    try {
      await archiveDay(supabase, gh, t.day, t.next_generation);
    } catch (e) {
      // Un jour en échec n'empêche pas les suivants ; il sera repris au prochain passage (rien n'a été supprimé)
      console.error(`${t.day} : ÉCHEC ${e instanceof Error ? e.message : e}`);
      failed.push(t.day);
    }
  }
  console.log(`${todo.length - failed.length} jour(s) archivé(s), ${failed.length} en échec.`);
  if (failed.length) process.exit(1);
}

if (isMain(import.meta.url)) main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
