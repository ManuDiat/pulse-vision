// Socle 13 : empreintes de sens des news, calculées gratuitement dans GitHub Actions (job « embed » de collect.yml).
// Modèle open source multilingue intfloat/multilingual-e5-small (port ONNX Xenova, quantifié 8 bits, ~120 Mo),
// exécuté sur le processeur du runner : aucun appel IA payant, aucune clé externe.
// Chaque news reçoit 384 nombres ; deux news proches par le sens ont des empreintes proches (similarité cosinus),
// quelle que soit leur langue. Texte : titre + début de l'extrait (fonction SQL _embedding_text, migration 0044).
// Usage :
//   npx tsx ai/embed.ts            calcule les empreintes manquantes (3 000 au plus par passage), puis purge > 30 jours
//   EMBED_DRY=1 npx tsx ai/embed.ts   essai sans écriture : 80 news récentes, affiche les paires les plus proches
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { db, must } from "../lib/db";

export const MODEL = "Xenova/multilingual-e5-small";
/** Préfixe attendu par la famille e5 ; « query: » pour tous les textes, car on compare des news entre elles */
const PREFIX = "query: ";
const BATCH = 32;
const SAVE_EVERY = 128;
const MAX_PER_RUN = Number(process.env.EMBED_MAX ?? 3000);

// Dossier du modèle téléchargé, mis en cache par GitHub Actions entre deux passages
if (process.env.EMBED_CACHE) env.cacheDir = process.env.EMBED_CACHE;

let extractor: FeatureExtractionPipeline | null = null;
async function model(): Promise<FeatureExtractionPipeline> {
  // Typage simplifié : la signature générique de pipeline() est trop lourde pour TypeScript
  const load = pipeline as unknown as (task: string, model: string, opts: { dtype: string }) => Promise<FeatureExtractionPipeline>;
  if (!extractor) extractor = await load("feature-extraction", MODEL, { dtype: "q8" });
  return extractor;
}

/** Empreintes normalisées (longueur 1) : le produit scalaire est la similarité cosinus */
export async function embed(texts: string[]): Promise<number[][]> {
  const m = await model();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const t = await m(texts.slice(i, i + BATCH).map((s) => PREFIX + s), { pooling: "mean", normalize: true });
    out.push(...(t.tolist() as number[][]));
  }
  return out;
}

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
/** Format texte de pgvector, arrondi pour alléger l'envoi (la base stocke en demi-précision) */
const toVector = (v: number[]) => `[${v.map((x) => x.toFixed(5)).join(",")}]`;

async function dryRun() {
  const rows = must(
    await db()
      .from("clusters")
      .select("id, title, title_full, articles(excerpt)")
      .gt("source_count", 0)
      .order("first_seen_at", { ascending: false })
      .limit(80),
    "lecture des news",
  ) as { id: number; title: string; title_full: string | null; articles: { excerpt: string | null }[] }[];
  const texts = rows.map((r) => {
    const ex = r.articles.find((a) => a.excerpt)?.excerpt?.slice(0, 400);
    return ((r.title_full || r.title) + (ex ? ` — ${ex}` : "")).slice(0, 600);
  });
  const t0 = Date.now();
  const vecs = await embed(texts);
  console.log(`${vecs.length} empreintes de ${vecs[0]?.length} nombres en ${((Date.now() - t0) / 1000).toFixed(1)} s (modèle compris)`);
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < vecs.length; i++) for (let j = i + 1; j < vecs.length; j++) pairs.push([dot(vecs[i], vecs[j]), i, j]);
  pairs.sort((a, b) => b[0] - a[0]);
  const show = (k: number) => (rows[k].title_full || rows[k].title).slice(0, 90);
  console.log("Paires les plus proches :");
  for (const [s, i, j] of pairs.slice(0, 15)) console.log(`${s.toFixed(3)}  #${rows[i].id} ${show(i)}\n       #${rows[j].id} ${show(j)}`);
  const sims = pairs.map((p) => p[0]);
  const q = (f: number) => sims[Math.floor(sims.length * f)].toFixed(3);
  console.log(`Répartition des similarités : 1 % = ${q(0.01)}, 10 % = ${q(0.1)}, médiane = ${q(0.5)}`);
}

async function run() {
  const t0 = Date.now();
  let done = 0;
  let pending: { id: number; embedding: string; src_hash: string }[] = [];
  const flush = async () => {
    if (!pending.length) return;
    must(await db().rpc("embedding_save", { p_model: MODEL, p_items: pending }), "enregistrement des empreintes");
    pending = [];
  };
  while (done < MAX_PER_RUN) {
    const todo = must(
      await db().rpc("embedding_todo", { p_model: MODEL, p_limit: Math.min(500, MAX_PER_RUN - done) }),
      "news à traiter",
    ) as { id: number; txt: string; src_hash: string }[];
    if (!todo.length) break;
    for (let i = 0; i < todo.length; i += SAVE_EVERY) {
      const part = todo.slice(i, i + SAVE_EVERY);
      const vecs = await embed(part.map((r) => r.txt));
      pending.push(...part.map((r, k) => ({ id: r.id, embedding: toVector(vecs[k]), src_hash: r.src_hash })));
      await flush();
    }
    done += todo.length;
    if (todo.length < Math.min(500, MAX_PER_RUN)) break;
  }
  const purged = must(await db().rpc("embedding_purge", { p_days: 30 }), "purge des anciennes empreintes") as number;
  console.log(`${done} empreinte(s) calculée(s), ${purged} purgée(s), en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (process.argv[1]?.endsWith("embed.ts")) {
  (process.env.EMBED_DRY === "1" ? dryRun() : run()).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
