// Archive froide (décision d'Emmanuel du 30/11 : « 30 jours complets + mémoire longue + archive froide »).
// Principe : aucune perte de données possible. Rien n'est jamais supprimé ici, ni en base ni dans le dépôt.
//
// Chaque jour J (UTC, par clusters.first_at) de plus de 30 jours, pas encore vérifié ou dont la révision a avancé
// (prune l'augmente quand une news diverge de l'archive), est exporté par archive_export_page (migration 0055) :
// pour chaque news, sa représentation canonique en texte (archive_doc), son md5 (l'empreinte que prune
// recalcule), les textes complets de ses articles avec leur md5 et ses liens de sens, tout dans le même
// instantané. Une génération suivante reprend telles quelles, depuis le fichier précédent vérifié, les news déjà
// effacées de la base et les textes déjà vidés (texte et md5 déjà vérifiés). Le fichier (JSON gzip, format 3) est
// annoncé en base (archive_attempts : génération et SHA-256) puis téléversé comme asset d'une Release du dépôt
// privé ManuDiat/pulse-vision-archives (release mois-YYYY-MM ; asset jour-YYYY-MM-DD.json.gz, puis .g2, .g3…),
// retéléchargé et vérifié (SHA-256 octet pour octet, format, md5 de chaque représentation, texte et lien,
// empreintes de sens, effectifs). Seulement alors archive_commit_day enregistre le jour, le manifeste, les fiches
// de mémoire longue et les compteurs, calculés à partir du fichier relu.
// Un asset déjà présent (passage interrompu) n'est adopté que s'il a été annoncé avec le même SHA-256 et se
// vérifie entièrement ; sinon sa génération est écartée en base (jamais réexaminée) et on passe à la suivante.
//
// Usage : npx tsx archive.ts               (lancé chaque jour par .github/workflows/archive.yml)
//         npx tsx archive.ts --dry-run [--day YYYY-MM-DD] [--out fichier.json.gz]
//           calcule l'export d'un jour (par défaut la veille, UTC) sans rien téléverser ni écrire en base,
//           et affiche sa taille brute et compressée.
// Environnement : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ARCHIVE_TOKEN (jeton fin, Contents read/write sur le dépôt).
import { createHash } from "node:crypto";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { createGzip, gunzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, must } from "./lib/db";
import { isMain } from "./lib/cli";
import { ALL_ACTORS } from "../src/lib/actors";

const REPO = process.env.ARCHIVE_REPO ?? "ManuDiat/pulse-vision-archives";
const API = "https://api.github.com";
const UPLOADS = "https://uploads.github.com";
/** Jours traités au plus par passage (rattrapage progressif après une panne) */
const MAX_DAYS_PER_RUN = 10;
/** News par page d'export (une page = un instantané) */
const PAGE = 200;
/** Limite d'un asset GitHub : 2 Gio ; on s'arrête bien avant */
const MAX_ASSET_BYTES = 1.5 * 1024 ** 3;
/**
 * Plafond mémoire : un jour entier (fichier précédent compris) est tenu en mémoire pour être fusionné, compté et
 * vérifié. Au-delà de 512 Mio de JSON (un jour réel en fait 5 à 10), le jour échoue clairement, sans téléverser.
 */
const MAX_RAW_BYTES = 512 * 1024 ** 2;
/** Générations examinées au plus pour un jour en un passage (une génération écartée n'est plus réexaminée) */
const MAX_GENERATIONS = 50;
/** Dimension des empreintes de sens (multilingual-e5-small) */
const EMBED_DIMS = 384;
const FORMAT = "pulse-vision-archive";
const FORMAT_VERSION = 3;

type Row = Record<string, unknown>;
type SourceInfo = { name: string; kind: string; url: string | null; reliability: number; lang: string | null };
/** Texte complet d'un article et son md5 calculé par la base (null et null : pas de texte ; "" a un md5) */
type Content = { content: string | null; md5: string | null };
/** Une news dans le fichier : sa représentation canonique telle quelle (texte), son md5, ses textes et ses liens */
export type FileCluster = {
  id: number;
  fingerprint: string;
  notable: boolean;
  dossier_title: string | null;
  doc: string;
  contents: Record<string, Content>;
  /** Lignes de semantic_links où la news figure (a ou b), en texte */
  links: string[];
};
type Counts = {
  clusters: number;
  articles: number;
  mentions: number;
  x_posts: number;
  topics: number;
  embeddings: number;
  revisions: number;
  question_hits: number;
  first_ranks: number;
  links: number;
  texts: number;
  from_previous: number;
};
const COUNT_KEYS: (keyof Counts)[] = ["clusters", "articles", "mentions", "x_posts", "topics", "embeddings", "revisions", "question_hits", "first_ranks", "links", "texts", "from_previous"];
export type ArchiveFile = {
  format: typeof FORMAT;
  version: number;
  day: string;
  generation: number;
  revision: number;
  exported_at: string;
  counts: Counts;
  /** Sources citées (données de référence, hors empreinte) */
  sources: Record<string, SourceInfo>;
  clusters: FileCluster[];
};
type Doc = {
  cluster: Row & { id: number; first_at?: string };
  articles: (Row & { id: number; mentions: (Row & { source_id?: number })[]; x_posts: Row[] })[];
  topics: (Row & { topic_id: number })[];
  embedding?: Row & { vector?: string };
  revisions: Row[];
  question_hits: Row[];
  first_rank?: Row;
};

// ---------------------------------------------------------------------------------------------------------
// Outils

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000));
export const releaseTag = (day: string) => `mois-${day.slice(0, 7)}`;
export const assetName = (day: string, generation: number) => (generation === 1 ? `jour-${day}.json.gz` : `jour-${day}.g${generation}.json.gz`);
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
const chunks = <T,>(xs: T[], n = 200): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isObj = (x: unknown): x is Row => typeof x === "object" && x !== null && !Array.isArray(x);
const safeId = (x: unknown, what: string): number => {
  const n = typeof x === "string" && /^\d+$/.test(x) ? Number(x) : x;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) throw new Error(`${what} : identifiant invalide ou trop grand (${String(x)})`);
  return n;
};
/** Octets de JSON d'une news (pour le plafond mémoire) */
const rawSize = (fc: FileCluster) =>
  Buffer.byteLength(fc.doc) + fc.links.reduce((n, l) => n + Buffer.byteLength(l), 0) + Object.values(fc.contents).reduce((n, c) => n + (c.content ? Buffer.byteLength(c.content) : 0), 0);

/** Empreinte de sens présente : elle doit être un vecteur complet de nombres finis, jamais ignorée en silence */
function checkVector(text: unknown, where: string) {
  if (typeof text !== "string" || !/^\[[^\]]+\]$/.test(text.trim())) throw new Error(`${where} : empreinte de sens illisible`);
  const parts = text.trim().slice(1, -1).split(",");
  if (parts.length !== EMBED_DIMS || parts.some((p) => p.trim() === "" || !Number.isFinite(Number(p))))
    throw new Error(`${where} : empreinte de sens de ${parts.length} valeurs (${EMBED_DIMS} attendues) ou mal formée`);
}

/** Fichier invalide (structure, empreintes, effectifs) : sa génération est écartée */
export class InvalidArchive extends Error {}
/** Jour au-delà des limites (mémoire ou taille d'asset) : échec du jour, sans nouvelle génération */
export class TooBig extends Error {}
/** Refus explicite de la base (raise) */
class Refused extends Error {}

// ---------------------------------------------------------------------------------------------------------
// Validation d'un fichier (mêmes règles à l'export, à la relecture et à la reprise d'un asset existant)

/**
 * Vérifie tout le fichier et renvoie ses représentations lues. Toute anomalie de structure (champ manquant, type
 * inattendu, id invalide ou en double…) lève InvalidArchive, jamais une autre erreur.
 * expectFromPrevious : nombre exact de news reprises de la génération précédente, connu à la construction.
 */
export function validateFile(f: ArchiveFile, day: string, generation: number, expectFromPrevious?: number): Map<number, Doc> {
  try {
    return validateInner(f, day, generation, expectFromPrevious);
  } catch (e) {
    if (e instanceof InvalidArchive) throw e;
    throw new InvalidArchive(`${day} g${generation} : structure invalide (${e instanceof Error ? e.message : String(e)})`);
  }
}

function validateInner(f: ArchiveFile, day: string, generation: number, expectFromPrevious?: number): Map<number, Doc> {
  const bad = (m: string) => new InvalidArchive(`${day} g${generation} : ${m}`);
  if (!isObj(f) || f.format !== FORMAT || f.version !== FORMAT_VERSION) throw bad(`format inconnu (${isObj(f) ? `${f.format} v${f.version}` : typeof f})`);
  if (f.day !== day || f.generation !== generation) throw bad(`fichier du ${f.day} g${f.generation}`);
  if (typeof f.exported_at !== "string" || Number.isNaN(Date.parse(f.exported_at)) || !Array.isArray(f.clusters) || !Number.isInteger(f.revision) || f.revision < 0)
    throw bad("fichier mal formé");
  if (!isObj(f.counts) || !isObj(f.sources)) throw bad("effectifs ou sources manquants");
  const fromPrevious = f.counts.from_previous;
  if (!Number.isInteger(fromPrevious) || fromPrevious < 0 || fromPrevious > f.clusters.length) throw bad(`from_previous invalide (${fromPrevious})`);
  if (expectFromPrevious !== undefined && fromPrevious !== expectFromPrevious) throw bad(`from_previous ${fromPrevious}, ${expectFromPrevious} attendu`);

  const docs = new Map<number, Doc>();
  const seenArticles = new Set<number>();
  const n: Counts = { clusters: 0, articles: 0, mentions: 0, x_posts: 0, topics: 0, embeddings: 0, revisions: 0, question_hits: 0, first_ranks: 0, links: 0, texts: 0, from_previous: fromPrevious };
  for (const fc of f.clusters) {
    if (!isObj(fc)) throw bad("entrée de news mal formée");
    const id = safeId(fc.id, "news");
    if (docs.has(id)) throw bad(`news ${id} en double`);
    if (typeof fc.doc !== "string" || typeof fc.fingerprint !== "string" || md5(fc.doc) !== fc.fingerprint) throw bad(`news ${id} : représentation différente de son empreinte`);
    if (typeof fc.notable !== "boolean" || (fc.dossier_title !== null && typeof fc.dossier_title !== "string")) throw bad(`news ${id} : drapeaux mal formés`);
    let doc: Doc;
    try {
      doc = JSON.parse(fc.doc) as Doc;
    } catch {
      throw bad(`news ${id} : représentation illisible`);
    }
    if (!isObj(doc) || !isObj(doc.cluster) || doc.cluster.id !== id || typeof doc.cluster.first_at !== "string" || doc.cluster.first_at.slice(0, 10) !== day)
      throw bad(`news ${id} : identifiant ou jour incohérent`);
    for (const k of ["articles", "topics", "revisions", "question_hits"] as const)
      if (!Array.isArray(doc[k]) || doc[k].some((x) => !isObj(x))) throw bad(`news ${id} : ${k} manquant ou mal formé`);
    if (doc.first_rank !== undefined && !isObj(doc.first_rank)) throw bad(`news ${id} : first_rank mal formé`);

    // Articles : ids uniques dans tout le fichier, un texte (et son md5) par article, rien de plus
    const articleIds: string[] = [];
    for (const a of doc.articles) {
      const aid = safeId(a.id, `article de ${id}`);
      if (seenArticles.has(aid)) throw bad(`article ${aid} en double`);
      seenArticles.add(aid);
      articleIds.push(String(aid));
      if (!Array.isArray(a.mentions) || !Array.isArray(a.x_posts)) throw bad(`article ${aid} : mentions ou posts X manquants`);
      n.mentions += a.mentions.length;
      n.x_posts += a.x_posts.length;
    }
    if (!isObj(fc.contents)) throw bad(`news ${id} : textes manquants`);
    const keys = Object.keys(fc.contents);
    if (keys.length !== articleIds.length || articleIds.some((a) => !Object.hasOwn(fc.contents, a))) throw bad(`news ${id} : textes et articles ne correspondent pas`);
    for (const aid of articleIds) {
      const c = fc.contents[aid];
      if (!isObj(c)) throw bad(`article ${aid} : texte mal formé`);
      if (c.content === null) {
        if (c.md5 !== null) throw bad(`article ${aid} : md5 sans texte`);
      } else if (typeof c.content !== "string" || c.md5 !== md5(c.content)) {
        throw bad(`article ${aid} : texte différent de son md5`);
      } else {
        n.texts++;
      }
    }

    // Liens de sens : lignes complètes où figure la news
    if (!Array.isArray(fc.links)) throw bad(`news ${id} : liens manquants`);
    for (const l of fc.links) {
      if (typeof l !== "string") throw bad(`news ${id} : lien mal formé`);
      const row = JSON.parse(l) as Row;
      if (!isObj(row) || (row.a !== id && row.b !== id)) throw bad(`news ${id} : lien qui ne la concerne pas`);
    }

    if (doc.embedding !== undefined) {
      if (!isObj(doc.embedding)) throw bad(`news ${id} : empreinte de sens mal formée`);
      try {
        checkVector(doc.embedding.vector, `news ${id}`);
      } catch (e) {
        throw bad((e as Error).message);
      }
      n.embeddings++;
    }
    n.clusters++;
    n.articles += articleIds.length;
    n.topics += doc.topics.length;
    n.revisions += doc.revisions.length;
    n.question_hits += doc.question_hits.length;
    if (doc.first_rank) n.first_ranks++;
    n.links += fc.links.length;
    docs.set(id, doc);
  }
  for (const k of COUNT_KEYS) {
    if (n[k] !== f.counts[k]) throw bad(`effectif ${k} : ${n[k]} dans le fichier, ${f.counts[k]} déclaré`);
  }
  return docs;
}

// ---------------------------------------------------------------------------------------------------------
// Export

type ExportRow = { id: number | string; doc: string; fingerprint: string; contents: Record<string, Content> | null; links: string[] | null; notable: boolean; dossier_title: string | null };

async function exportClusters(supabase: SupabaseClient, day: string): Promise<{ clusters: FileCluster[]; bytes: number }> {
  const out: FileCluster[] = [];
  let bytes = 0;
  for (let after = 0; ; ) {
    const rows = must(await supabase.rpc("archive_export_page", { p_day: day, p_after: after, p_limit: PAGE }), `export du ${day}`) as ExportRow[];
    for (const r of rows) {
      const fc: FileCluster = {
        id: safeId(r.id, "news"),
        fingerprint: r.fingerprint,
        notable: !!r.notable,
        dossier_title: r.dossier_title ?? null,
        doc: r.doc,
        contents: r.contents ?? {},
        links: r.links ?? [],
      };
      bytes += rawSize(fc);
      if (bytes > MAX_RAW_BYTES) throw new TooBig(`${day} : plus de ${MAX_RAW_BYTES / 1024 ** 2} Mio de données, au-delà du plafond mémoire ; aucune génération créée`);
      out.push(fc);
    }
    if (rows.length < PAGE) return { clusters: out, bytes };
    after = out[out.length - 1].id;
  }
}

async function sourcesOf(supabase: SupabaseClient, clusters: FileCluster[], known: Record<string, SourceInfo> = {}): Promise<Record<string, SourceInfo>> {
  const ids = new Set<number>();
  for (const fc of clusters) {
    const doc = JSON.parse(fc.doc) as Doc;
    for (const a of doc.articles ?? []) for (const m of [...(a.mentions ?? []), ...(a.x_posts ?? [])]) if (Number.isInteger(m.source_id)) ids.add(Number(m.source_id));
  }
  const out: Record<string, SourceInfo> = {};
  for (const part of chunks([...ids].filter((i) => !known[String(i)]))) {
    const rows = must(await supabase.from("sources").select("id, name, kind, url, reliability, lang").in("id", part), "sources") as (SourceInfo & { id: number })[];
    for (const { id, ...s } of rows) out[String(id)] = s;
  }
  for (const i of ids) if (!out[String(i)] && known[String(i)]) out[String(i)] = known[String(i)];
  return out;
}

/**
 * Fichier d'un jour : export courant, plus (génération suivante) les news du fichier précédent qui ne sont plus
 * en base, reprises telles quelles. Un texte vidé en base depuis (prune ne vide qu'un texte archivé) est repris
 * du fichier précédent, avec son md5 déjà vérifié.
 */
async function buildFile(supabase: SupabaseClient, day: string, generation: number, revision: number, previous: ArchiveFile | null): Promise<ArchiveFile> {
  const exportedAt = new Date().toISOString();
  const { clusters: fresh, bytes } = await exportClusters(supabase, day);
  let total = bytes;
  const byId = new Map(fresh.map((c) => [c.id, c]));
  let fromPrevious = 0;
  if (previous) {
    for (const old of previous.clusters) {
      const cur = byId.get(old.id);
      if (!cur) {
        byId.set(old.id, old);
        fromPrevious++;
        total += rawSize(old);
        continue;
      }
      for (const [aid, c] of Object.entries(cur.contents)) {
        const was = old.contents[aid];
        if (c.content === null && was && typeof was.content === "string") {
          cur.contents[aid] = { content: was.content, md5: was.md5 };
          total += Buffer.byteLength(was.content);
        }
      }
    }
  }
  if (total > MAX_RAW_BYTES) throw new TooBig(`${day} : ${(total / 1024 ** 2).toFixed(0)} Mio de données avec la génération précédente, au-delà du plafond mémoire ; aucune génération créée`);
  const clusters = [...byId.values()].sort((a, b) => a.id - b.id);
  const sources = await sourcesOf(supabase, clusters, previous?.sources);
  const f: ArchiveFile = {
    format: FORMAT,
    version: FORMAT_VERSION,
    day,
    generation,
    revision,
    exported_at: exportedAt,
    counts: countOf(clusters, fromPrevious),
    sources,
    clusters,
  };
  validateFile(f, day, generation, fromPrevious);
  return f;
}

function countOf(clusters: FileCluster[], fromPrevious: number): Counts {
  const n: Counts = { clusters: 0, articles: 0, mentions: 0, x_posts: 0, topics: 0, embeddings: 0, revisions: 0, question_hits: 0, first_ranks: 0, links: 0, texts: 0, from_previous: fromPrevious };
  for (const fc of clusters) {
    const doc = JSON.parse(fc.doc) as Doc;
    n.clusters++;
    n.articles += doc.articles.length;
    n.topics += doc.topics.length;
    n.revisions += doc.revisions.length;
    n.question_hits += doc.question_hits.length;
    if (doc.first_rank) n.first_ranks++;
    if (doc.embedding) n.embeddings++;
    n.links += fc.links.length;
    for (const a of doc.articles) {
      n.mentions += a.mentions.length;
      n.x_posts += a.x_posts.length;
      if (fc.contents[String(a.id)]?.content != null) n.texts++;
    }
  }
  return n;
}

/** gzip en flux : taille contrôlée au fil de l'eau, SHA-256 calculé en même temps */
async function gzipFile(f: ArchiveFile): Promise<{ gz: Buffer; sha: string; raw: number }> {
  const gzip = createGzip({ level: 9 });
  const hash = createHash("sha256");
  const parts: Buffer[] = [];
  let size = 0;
  let raw = 0;
  gzip.on("data", (c: Buffer) => {
    size += c.length;
    if (size > MAX_ASSET_BYTES) gzip.destroy(new TooBig(`${f.day} : archive compressée au-delà de 1,5 Gio ; aucune génération créée`));
    hash.update(c);
    parts.push(c);
  });
  const ended = new Promise<void>((resolve, reject) => {
    gzip.on("end", resolve);
    gzip.on("error", reject);
  });
  const write = async (s: string) => {
    raw += Buffer.byteLength(s);
    if (!gzip.write(s)) await Promise.race([once(gzip, "drain"), ended]);
  };
  const { clusters, ...head } = f;
  await write(JSON.stringify(head).slice(0, -1) + ',"clusters":[');
  for (let i = 0; i < clusters.length; i++) await write((i ? "," : "") + JSON.stringify(clusters[i]));
  await write("]}");
  gzip.end();
  await ended;
  const gz = Buffer.concat(parts);
  if (gz.length > MAX_ASSET_BYTES) throw new TooBig(`${f.day} : archive de ${gz.length} octets, au-delà de la limite ; aucune génération créée`);
  return { gz, sha: hash.digest("hex"), raw };
}

// ---------------------------------------------------------------------------------------------------------
// Manifeste, fiches et compteurs : tout vient du fichier relu (news déjà effacées comprises)

export function derive(f: ArchiveFile, docs: Map<number, Doc>) {
  const manifest: Row[] = [];
  const memory: Row[] = [];
  const daily = new Map<string, { dimension: string; key: string; news: number; notable: number }>();
  const add = (dimension: string, key: string, notable: boolean) => {
    const k = `${dimension}\u0000${key}`;
    const r = daily.get(k) ?? { dimension, key, news: 0, notable: 0 };
    r.news++;
    if (notable) r.notable++;
    daily.set(k, r);
  };
  for (const fc of f.clusters) {
    const doc = docs.get(fc.id)!;
    const c = doc.cluster;
    const outlets = new Set<string>();
    // Article principal : comme la carte du site, la rédaction la plus fiable (pas un post X sauf news X seule).
    // Lien et média viennent toujours du même article ; sans mention connue, le premier article.
    let main: { url: string | null; name: string | null; rank: [number, number, number] } | null = null;
    for (const a of doc.articles) {
      for (const m of a.mentions) {
        const s = f.sources[String(m.source_id)];
        if (!s) continue;
        const name = s.kind === "rss" && a.origin_host ? String(a.origin_name || s.name) : s.name;
        if (s.kind !== "x") outlets.add(name);
        const rank: [number, number, number] = [s.kind === "x" && !c.x_only ? 1 : 0, -s.reliability, a.id];
        const better = !main || rank[0] < main.rank[0] || (rank[0] === main.rank[0] && (rank[1] < main.rank[1] || (rank[1] === main.rank[1] && rank[2] < main.rank[2])));
        if (better) main = { url: typeof a.url === "string" ? a.url : null, name, rank };
      }
    }
    if (!main && doc.articles[0]) {
      const a = doc.articles[0];
      main = { url: typeof a.url === "string" ? a.url : null, name: typeof a.origin_name === "string" ? a.origin_name : null, rank: [0, 0, a.id] };
    }
    const visible = Number(c.source_count ?? 0) > 0 && (c.verdict === 1 || (c.verdict == null && !c.ai_hidden));
    const topics = doc.topics.map((t) => Number(t.topic_id));
    manifest.push({
      id: fc.id,
      fp: fc.fingerprint,
      articles: Object.fromEntries(Object.entries(fc.contents).map(([aid, t]) => [aid, t.md5])),
      links: fc.links.map(md5),
      notable: fc.notable,
    });
    if (visible) {
      if (c.category) add("theme", String(c.category), fc.notable);
      for (const t of topics) add("sujet", String(t), fc.notable);
      const title = String(c.title_fr || c.title || "");
      for (const a of ALL_ACTORS) if (a.test(title)) add("acteur", a.slug, fc.notable);
      for (const o of outlets) add("media", o, fc.notable);
    }
    if (fc.notable) {
      memory.push({
        cluster_id: fc.id,
        first_at: c.first_at,
        title: c.title_fr || c.title || "(sans titre)",
        title_vo: c.title_full || c.title || null,
        category: c.category ?? null,
        relevance: c.relevance ?? null,
        popularity: c.popularity ?? null,
        scope: c.scope ?? null,
        consequence: c.consequence ?? null,
        source_count: c.source_count ?? null,
        main_url: main?.url ?? null,
        main_source: main?.name ?? null,
        media: [...outlets].sort().slice(0, 10),
        topics,
        dossier_id: c.dossier_id ?? null,
        dossier_title: fc.dossier_title,
        verdict: c.verdict ?? null,
      });
    }
  }
  return { ids: f.clusters.map((c) => c.id), manifest, memory, daily: [...daily.values()] };
}

// ---------------------------------------------------------------------------------------------------------
// GitHub

type Release = { id: number; tag_name: string };
type Asset = { id: number; name: string; size: number; state: string; digest?: string | null };

export class GitHub {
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

  async release(tag: string, create: boolean): Promise<Release | null> {
    const r = await this.call("GET", `/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`);
    if (r.ok) return (await r.json()) as Release;
    if (r.status !== 404) throw new Error(`Release ${tag} illisible : ${r.status} ${(await r.text()).slice(0, 200)}`);
    if (!create) return null;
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

  /** Téléchargement avec nouveaux essais sur le même asset (réseau, 5xx, 429) ; taille bornée par l'appelant */
  async download(asset: Asset): Promise<Buffer> {
    let last: unknown;
    for (let attempt = 1; attempt <= 4; attempt++) {
      let r: Response;
      try {
        // Le contenu est servi par une redirection : fetch la suit sans renvoyer le jeton à l'autre domaine
        r = await this.call("GET", `/repos/${REPO}/releases/assets/${asset.id}`, undefined, { Accept: "application/octet-stream" });
      } catch (e) {
        last = e; // réseau : nouvel essai
        await sleep(2000 * attempt);
        continue;
      }
      if (r.ok) {
        try {
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length === asset.size) return buf;
          last = new Error(`${asset.name} : ${buf.length} octets reçus, ${asset.size} annoncés`);
        } catch (e) {
          last = e; // coupure pendant la lecture : nouvel essai
        }
      } else {
        last = new Error(`Téléchargement de ${asset.name} : ${r.status}`);
        if (r.status < 500 && r.status !== 429) throw last;
      }
      await sleep(2000 * attempt);
    }
    throw last;
  }

  async upload(release: Release, name: string, data: Buffer): Promise<Asset> {
    const url = `${UPLOADS}/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`;
    const r = await this.call("POST", url, new Blob([new Uint8Array(data)]), { "Content-Type": "application/gzip" });
    if (!r.ok) throw new Error(`Téléversement de ${name} : ${r.status} ${(await r.text()).slice(0, 300)}`);
    return (await r.json()) as Asset;
  }
}

/** Lecture d'un fichier téléchargé : décompression, lecture et validation complète (toute anomalie : InvalidArchive) */
function readFile(buf: Buffer, day: string, generation: number, expectFromPrevious?: number): { f: ArchiveFile; docs: Map<number, Doc> } {
  let f: ArchiveFile;
  try {
    f = JSON.parse(gunzipSync(buf, { maxOutputLength: MAX_RAW_BYTES * 2 }).toString("utf8")) as ArchiveFile;
  } catch (e) {
    throw new InvalidArchive(`${day} g${generation} : fichier illisible (${(e as Error).message})`);
  }
  return { f, docs: validateFile(f, day, generation, expectFromPrevious) };
}

// ---------------------------------------------------------------------------------------------------------
// Passage

type DayRow = { day: string; generation: number; asset_name: string; release_tag: string; sha256: string };

async function dayRow(supabase: SupabaseClient, day: string): Promise<DayRow | null> {
  const r = await supabase.from("archive_days").select("day, generation, asset_name, release_tag, sha256").eq("day", day).maybeSingle();
  if (r.error) throw new Error(`archive_days ${day} : ${r.error.message}`);
  return r.data as DayRow | null;
}

/** Annonce d'une génération : SHA-256 attendu, ou null ; écartée */
async function attemptOf(supabase: SupabaseClient, day: string, generation: number): Promise<{ sha256: string | null; rejected_at: string | null } | null> {
  const r = await supabase.from("archive_attempts").select("sha256, rejected_at").eq("day", day).eq("generation", generation).maybeSingle();
  if (r.error) throw new Error(`archive_attempts ${day} g${generation} : ${r.error.message}`);
  return r.data as { sha256: string | null; rejected_at: string | null } | null;
}

/** Écarte une génération pour de bon : elle ne sera plus réexaminée (l'asset reste dans le dépôt) */
async function reject(supabase: SupabaseClient, day: string, generation: number, reason: string) {
  must(await supabase.rpc("archive_attempt_reject", { p_day: day, p_generation: generation, p_reason: reason }), `rejet de ${day} g${generation}`);
  console.log(`${day} : g${generation} écartée (${reason}) ; l'asset éventuel reste dans le dépôt`);
}

/**
 * Enregistre en base un fichier relu et vérifié. Refus explicite de la base (raise) : Refused. Autre erreur
 * (réseau, délai : issue inconnue) : on relit archive_days ; si le même fichier y est, c'est fait ; sinon un
 * nouvel essai, puis échec. Jamais de suppression.
 */
async function commit(supabase: SupabaseClient, f: ArchiveFile, docs: Map<number, Doc>, asset: Asset, sha: string) {
  const d = derive(f, docs);
  const args = {
    p_day: f.day,
    p_generation: f.generation,
    p_revision: f.revision,
    p_release_tag: releaseTag(f.day),
    p_asset_name: asset.name,
    p_bytes: asset.size,
    p_sha256: sha,
    p_snapshot_at: f.exported_at,
    p_counts: f.counts,
    p_ids: d.ids,
    p_manifest: d.manifest,
    p_memory: d.memory,
    p_daily: d.daily,
  };
  for (let attempt = 1; ; attempt++) {
    const r = await supabase.rpc("archive_commit_day", args);
    if (!r.error) return r.data as { unchanged: boolean; memory?: number };
    if (r.error.code === "P0001") throw new Refused(`${f.day} : refusé par la base : ${r.error.message}`);
    const row = await dayRow(supabase, f.day).catch(() => null);
    if (row?.sha256 === sha) return { unchanged: true };
    if (attempt >= 2) throw new Error(`${f.day} : enregistrement impossible : ${r.error.message}`);
    console.log(`${f.day} : enregistrement à retenter (${r.error.message})`);
    await sleep(3000);
  }
}

/** Fichier vérifié en place pour ce jour (pour la génération suivante) : téléchargé et contrôlé contre archive_days */
async function previousFile(gh: GitHub, row: DayRow): Promise<ArchiveFile> {
  const rel = await gh.release(row.release_tag, false);
  const asset = rel && (await gh.assets(rel)).find((a) => a.name === row.asset_name);
  if (!asset) throw new Error(`${row.day} : fichier en place ${row.asset_name} introuvable, génération suivante impossible`);
  if (asset.size > MAX_ASSET_BYTES) throw new TooBig(`${row.day} : fichier en place ${row.asset_name} au-delà de la limite`);
  const buf = await gh.download(asset);
  if (sha256(buf) !== row.sha256) throw new Error(`${row.day} : fichier en place ${row.asset_name} différent de celui vérifié (SHA-256)`);
  return readFile(buf, row.day, row.generation).f;
}

/**
 * Archive un jour à partir de la génération nextGeneration (au-dessus de celle en place et de toute génération
 * écartée, donnée par archive_days_todo). Un asset existant est examiné une fois : adopté, ou sa génération est
 * écartée. Une erreur réseau ou un jour trop gros : échec du jour, rien d'écarté, repris au passage suivant.
 */
async function archiveDay(supabase: SupabaseClient, gh: GitHub, day: string, nextGeneration: number, revision: number) {
  const row = await dayRow(supabase, day);
  if (nextGeneration <= (row?.generation ?? 0)) throw new Error(`${day} : génération en place changée pendant le passage, repris au suivant`);
  const release = (await gh.release(releaseTag(day), true))!;
  const existing = new Map((await gh.assets(release)).map((a) => [a.name, a]));

  for (let generation = nextGeneration; generation < nextGeneration + MAX_GENERATIONS; generation++) {
    const name = assetName(day, generation);
    const found = existing.get(name);

    if (found) {
      // Asset d'un passage précédent interrompu : adopté seulement s'il a été annoncé avec ce SHA-256, qu'il se
      // vérifie entièrement et que la base l'accepte ; sinon sa génération est écartée (l'asset reste).
      const attempt = await attemptOf(supabase, day, generation);
      let why: string | null = null;
      if (attempt?.rejected_at) why = "déjà écartée";
      else if (!attempt?.sha256) why = "asset jamais annoncé";
      else if (found.state !== "uploaded") why = `asset incomplet (${found.state})`;
      else if (found.size > MAX_ASSET_BYTES) why = `asset de ${found.size} octets, au-delà de la limite`;
      else if (found.digest && found.digest !== `sha256:${attempt.sha256}`) why = "SHA-256 annoncé par GitHub différent de celui attendu";
      if (why) {
        await reject(supabase, day, generation, why);
        continue;
      }
      const buf = await gh.download(found); // erreur réseau : échec du jour, même asset au prochain passage
      const sha = sha256(buf);
      try {
        if (sha !== attempt!.sha256) throw new InvalidArchive(`${name} : SHA-256 différent de celui annoncé avant l'envoi`);
        const { f, docs } = readFile(buf, day, generation);
        const r = await commit(supabase, f, docs, found, sha);
        console.log(`${day} : ${name} existant vérifié et enregistré${r.unchanged ? " (déjà en place)" : ""}`);
        return;
      } catch (e) {
        if (!(e instanceof InvalidArchive) && !(e instanceof Refused)) throw e;
        await reject(supabase, day, generation, e.message);
        continue;
      }
    }

    const previous = row ? await previousFile(gh, row) : null;
    const f = await buildFile(supabase, day, generation, revision, previous);
    const { gz, sha } = await gzipFile(f); // trop gros : TooBig, rien d'annoncé ni de téléversé
    must(await supabase.rpc("archive_attempt_record", { p_day: day, p_generation: generation, p_sha256: sha }), `annonce de ${name}`);
    const asset = await gh.upload(release, name, gz);
    const back = await gh.download(asset);
    if (sha256(back) !== sha) {
      await reject(supabase, day, generation, "relu différent du fichier produit (SHA-256)");
      throw new Error(`${day} : ${name} relu différent du fichier produit ; génération écartée, la suivante au prochain passage`);
    }
    let r: { unchanged: boolean; memory?: number };
    let f2: ArchiveFile;
    try {
      const read = readFile(back, day, generation, f.counts.from_previous);
      f2 = read.f;
      r = await commit(supabase, f2, read.docs, asset, sha);
    } catch (e) {
      if (e instanceof InvalidArchive || e instanceof Refused) await reject(supabase, day, generation, e.message);
      throw e;
    }
    console.log(
      `${day} : ${name} archivé et vérifié (${f2.counts.clusters} news dont ${f2.counts.from_previous} reprises, ${f2.counts.articles} articles, ${r.memory ?? 0} fiches, ${(gz.length / 1024).toFixed(0)} Ko)`,
    );
    return;
  }
  throw new Error(`${day} : aucune génération utilisable parmi ${MAX_GENERATIONS} examinées (écartées : reprise au-dessus au prochain passage)`);
}

async function dryRun(supabase: SupabaseClient, args: string[]) {
  const i = args.indexOf("--day");
  const day = i >= 0 ? args[i + 1] : addDays(isoDay(new Date()), -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) throw new Error("--day attend une date AAAA-MM-JJ");
  const t0 = Date.now();
  const f = await buildFile(supabase, day, 1, 0, null);
  const { gz, sha, raw } = await gzipFile(f);
  const { f: back, docs } = readFile(gz, day, 1, 0);
  const d = derive(back, docs);
  console.log(`Essai à sec du ${day} (${releaseTag(day)}/${assetName(day, 1)}) en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`  effectifs : ${JSON.stringify(back.counts)}`);
  console.log(`  manifeste : ${d.manifest.length} news, ${d.memory.length} fiches, ${d.daily.length} compteurs`);
  console.log(`  JSON brut : ${(raw / 1024).toFixed(0)} Ko ; gzip : ${(gz.length / 1024).toFixed(0)} Ko (${((100 * gz.length) / raw).toFixed(1)} %) ; SHA-256 ${sha.slice(0, 16)}…`);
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

  const todo = must(await supabase.rpc("archive_days_todo", { p_limit: MAX_DAYS_PER_RUN }), "jours à archiver") as { day: string; next_generation: number; revision: number }[];
  if (!todo.length) {
    console.log("Rien à archiver.");
    return;
  }
  const failed: string[] = [];
  for (const t of todo) {
    try {
      await archiveDay(supabase, gh, t.day, t.next_generation, t.revision);
    } catch (e) {
      // Un jour en échec n'empêche pas les suivants ; il sera repris au prochain passage (rien n'a été supprimé)
      console.error(`${t.day} : ÉCHEC ${e instanceof TooBig ? "(jour trop gros) " : ""}${e instanceof Error ? e.message : e}`);
      failed.push(t.day);
    }
  }
  console.log(`${todo.length - failed.length} jour(s) archivé(s), ${failed.length} en échec.`);
  if (failed.length) process.exit(1);
}

if (isMain(import.meta.url))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });

// Pour les essais locaux
export { archiveDay, buildFile, gzipFile, readFile };
