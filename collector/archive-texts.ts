// Textes complets de plus de 7 jours (accord d'Emmanuel du 22/12/2026) : rangés dans le dépôt privé
// ManuDiat/pulse-vision-archives, puis vidés de la base. Un texte n'est vidé qu'après vérification de sa copie.
//
// Pour chaque jour UTC (articles.first_seen_at) de plus de 7 jours pleins qui a encore des textes en base :
// export, md5 de chaque texte comparé à celui de la base, envoi dans la Release mois-YYYY-MM (asset
// textes-YYYY-MM-DD.json.gz, puis .p2, .p3… si des textes arrivent après coup), retéléchargement, SHA-256 octet
// pour octet, relecture et md5 de chaque texte du fichier relu. Seulement alors article_texts_commit (migration
// 0080) enregistre le fichier et vide les textes dont le md5 en base est encore celui du fichier.
// Un fichier envoyé mais jamais enregistré (passage interrompu) reste dans le dépôt sans effet : les textes
// sont toujours en base et repartent dans la partie suivante.
//
// Usage : npx tsx archive-texts.ts               (chaque jour, .github/workflows/archive.yml)
//         npx tsx archive-texts.ts --dry-run     prépare et vérifie les fichiers sans rien envoyer ni vider
// Environnement : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ARCHIVE_TOKEN.
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GitHub, releaseTag } from "./archive";
import { isMain } from "./lib/cli";
import { db, must } from "./lib/db";

/** Jours traités au plus par passage (le premier passage en rattrape une vingtaine) */
const MAX_DAYS_PER_RUN = 40;
const PAGE = 200;
/** Un jour réel fait 2 à 5 Mo ; au-delà de 256 Mio, échec du jour sans rien vider */
const MAX_RAW_BYTES = 256 * 1024 ** 2;
const FORMAT = "pulse-vision-textes";
const FORMAT_VERSION = 1;

export type TextRow = { id: number; cluster_id: number; url: string; title: string; content: string; md5: string };
export type TextFile = { format: typeof FORMAT; version: number; day: string; part: number; exported_at: string; count: number; texts: TextRow[] };
type Todo = { day: string; texts: number; next_part: number };
/** Ce dont le rangement a besoin de GitHub (remplacé par un faux dans les tests) */
export type Store = Pick<GitHub, "release" | "assets" | "upload" | "download">;

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
export const textAssetName = (day: string, part: number) => (part === 1 ? `textes-${day}.json.gz` : `textes-${day}.p${part}.json.gz`);

/** Contrôle complet d'un fichier : toute anomalie lève une erreur, donc rien n'est vidé */
export function checkTextFile(f: TextFile, day: string, part: number): TextFile {
  const bad = (m: string) => new Error(`${textAssetName(day, part)} : ${m}`);
  if (!f || f.format !== FORMAT || f.version !== FORMAT_VERSION) throw bad("format inconnu");
  if (f.day !== day || f.part !== part) throw bad(`fichier du ${f.day}, partie ${f.part}`);
  if (!Array.isArray(f.texts) || !f.texts.length || f.count !== f.texts.length) throw bad("effectif faux");
  const seen = new Set<number>();
  for (const t of f.texts) {
    if (!Number.isSafeInteger(t.id) || t.id <= 0 || seen.has(t.id)) throw bad(`article invalide ou en double (${t.id})`);
    seen.add(t.id);
    if (typeof t.content !== "string" || md5(t.content) !== t.md5) throw bad(`article ${t.id} : texte différent de son md5`);
  }
  return f;
}

/** Lecture d'un fichier compressé, avec le contrôle complet */
export function readTextFile(gz: Buffer, day: string, part: number): TextFile {
  return checkTextFile(JSON.parse(gunzipSync(gz, { maxOutputLength: MAX_RAW_BYTES * 2 }).toString("utf8")) as TextFile, day, part);
}

/** Textes d'un jour encore en base */
async function exportDay(supabase: SupabaseClient, day: string): Promise<TextRow[]> {
  const out: TextRow[] = [];
  let bytes = 0;
  for (let after = 0; ; ) {
    const rows = must(await supabase.rpc("article_texts_page", { p_day: day, p_after: after, p_limit: PAGE }), `textes du ${day}`) as TextRow[];
    // Jusqu'à une page vide : une réponse raccourcie par l'API ne fait oublier aucun texte
    if (!rows.length) return out;
    for (const r of rows) {
      bytes += Buffer.byteLength(r.content);
      if (bytes > MAX_RAW_BYTES) throw new Error(`${day} : plus de ${MAX_RAW_BYTES / 1024 ** 2} Mio de textes`);
      out.push({ ...r, id: Number(r.id), cluster_id: Number(r.cluster_id) });
    }
    const last = out[out.length - 1].id;
    if (!Number.isSafeInteger(last) || last <= after) throw new Error(`${day} : pagination incohérente (${last} après ${after})`);
    after = last;
  }
}

function pack(day: string, part: number, texts: TextRow[]): Buffer {
  const f: TextFile = { format: FORMAT, version: FORMAT_VERSION, day, part, exported_at: new Date().toISOString(), count: texts.length, texts };
  checkTextFile(f, day, part);
  return gzipSync(JSON.stringify(f), { level: 9 });
}

/** Partie libre : au-dessus de celles enregistrées en base et de tout fichier déjà présent dans la Release */
export function freePart(day: string, nextPart: number, names: string[]): number {
  const taken = new Set(names);
  let part = nextPart;
  while (taken.has(textAssetName(day, part))) part++;
  return part;
}

/** Range un jour : renvoie le nombre de textes copiés et vidés */
export async function archiveTextDay(supabase: SupabaseClient, gh: Store, t: Todo): Promise<{ texts: number; cleared: number; name: string; bytes: number }> {
  const rows = await exportDay(supabase, t.day);
  if (!rows.length) return { texts: 0, cleared: 0, name: "", bytes: 0 };
  const tag = releaseTag(t.day);
  const release = (await gh.release(tag, true))!;
  const part = freePart(t.day, t.next_part, (await gh.assets(release)).map((a) => a.name));
  const name = textAssetName(t.day, part);
  const gz = pack(t.day, part, rows);
  const sha = sha256(gz);
  const asset = await gh.upload(release, name, gz);
  const back = await gh.download(asset);
  if (sha256(back) !== sha) throw new Error(`${name} : relu différent du fichier envoyé, textes gardés en base`);
  // La liste à vider vient du fichier relu, jamais de l'export en mémoire
  const items = readTextFile(back, t.day, part).texts.map((x) => ({ id: x.id, md5: x.md5 }));
  const args = { p_day: t.day, p_part: part, p_release_tag: tag, p_asset_name: name, p_bytes: back.length, p_sha256: sha, p_items: items };
  let r = await supabase.rpc("article_texts_commit", args);
  // Réponse perdue ou délai : un second essai est sans danger (même partie, même SHA-256 : la base répond 0)
  if (r.error && r.error.code !== "P0001") r = await supabase.rpc("article_texts_commit", args);
  return { texts: items.length, cleared: must(r, `enregistrement de ${name}`) as number, name, bytes: back.length };
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  const supabase = db();
  const todo = must(await supabase.rpc("article_texts_todo", { p_limit: MAX_DAYS_PER_RUN }), "jours de textes à ranger") as Todo[];
  if (!todo.length) {
    console.log("Aucun texte de plus de 7 jours en base.");
    return;
  }
  if (dry) {
    for (const t of todo) {
      const gz = pack(t.day, t.next_part, await exportDay(supabase, t.day));
      console.log(`${t.day} : ${readTextFile(gz, t.day, t.next_part).count} textes, ${(gz.length / 1024).toFixed(0)} Ko compressés (essai à sec)`);
    }
    return;
  }
  const token = process.env.ARCHIVE_TOKEN?.trim();
  if (!token) throw new Error("ARCHIVE_TOKEN manquant");
  const gh = new GitHub(token);
  await gh.checkRepo();
  let failed = 0;
  for (const t of todo) {
    try {
      const r = await archiveTextDay(supabase, gh, t);
      if (r.texts) console.log(`${t.day} : ${r.name} vérifié (${r.texts} textes, ${(r.bytes / 1024).toFixed(0)} Ko), ${r.cleared} vidés de la base${r.cleared < r.texts ? ` (${r.texts - r.cleared} changés entre-temps, laissés tels quels)` : ""}`);
    } catch (e) {
      // Un jour en échec garde ses textes en base et sera repris au passage suivant
      failed++;
      console.error(`${t.day} : ÉCHEC ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`${todo.length - failed} jour(s) de textes rangé(s), ${failed} en échec.`);
  if (failed) process.exit(1);
}

if (isMain(import.meta.url))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
