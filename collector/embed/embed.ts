// Socle 13 : empreintes de sens des news, calculées gratuitement dans GitHub Actions (job « embed » de collect.yml).
// Paquet à part (collector/embed) : seul ce job installe le modèle et onnxruntime ; la collecte n'en dépend pas.
// Modèle open source multilingue intfloat/multilingual-e5-small (port ONNX Xenova, quantifié 8 bits, ~120 Mo),
// exécuté sur le processeur du runner : aucun appel IA payant, aucune clé externe.
// Chaque news reçoit 384 nombres ; deux news proches par le sens ont des empreintes proches (similarité cosinus),
// quelle que soit leur langue. Texte : titre + début de l'extrait (fonction SQL _embedding_text, migration 0045),
// ou, interrupteur app_config.embedding_text = 'fr' (migration 0065), titre + début du résumé FRANÇAIS dès que la
// notation les a écrits : la news est alors recalculée une fois quand sa traduction arrive. Mesure avant bascule :
// embed/mesure.ts (lecture seule).
// Usage :
//   npx tsx embed/embed.ts         calcule les empreintes manquantes (3 000 au plus par passage), puis purge > 30 jours
//   EMBED_DRY=1 [EMBED_MODELS=a,b] npx tsx embed/embed.ts   essai sans écriture : compare des modèles sur de vraies paires
// Choix du 29/11 : multilingual-e5-small sépare mieux les doublons (AUC 0,973, 83 % des vraies paires trouvées
// à 2 % de faux positifs) que paraphrase-multilingual-MiniLM-L12-v2 (0,961, 75 %), pour un temps égal (~6 s pour 240 textes).
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { db, must } from "../lib/db";

export const MODEL = "Xenova/multilingual-e5-small";
/** Révision épinglée du modèle (commit Hugging Face du 22/07/2025) : un changement côté dépôt ne passe pas en silence */
const REVISION = process.env.EMBED_REVISION ?? "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
/** Préfixe attendu par la famille e5 ; « query: » pour tous les textes, car on compare des news entre elles */
let currentModel = MODEL;
let currentPrefix = "query: ";
const BATCH = 32;
const SAVE_EVERY = 128;
const MAX_PER_RUN = Number(process.env.EMBED_MAX ?? 3000);
/**
 * Seuil des liens de sens (idée 18, migration 0046) : deux news de groupes différents au-dessus de ce seuil
 * sont traitées comme le même événement. Mesuré le 29/11 sur les 3 000 premières empreintes : au-dessus de 0,94, presque toujours le même événement ; entre 0,90 et 0,94, souvent un sujet voisin seulement.
 * Depuis 0068, le seuil est choisi PAR LA BASE pour chaque paire (embedding_seuil) : 0,94 entre textes d'origine,
 * 0,951 entre deux empreintes françaises (même volume, en restant strict : ces liens se créent sans IA).
 * EMBED_LINK_MIN force un seuil unique pour un essai ; sinon null.
 */
export const LINK_MIN: number | null = process.env.EMBED_LINK_MIN ? Number(process.env.EMBED_LINK_MIN) : null;
/**
 * Questions permanentes (idée 14, migration 0051) : présélection des news proches d'une question. Essai du 29/11
 * sur 6 questions : au-dessus de 0,80 on garde les vraies réponses mais aussi beaucoup de news « IA » génériques,
 * d'où une présélection bornée (QUESTION_DAILY par question sur 24 h, les plus proches d'abord) que l'IA trie.
 */
const QUESTION_MIN = 0.8;
const QUESTION_DAILY = 20;

// Dossier du modèle téléchargé, mis en cache par GitHub Actions entre deux passages
if (process.env.EMBED_CACHE) env.cacheDir = process.env.EMBED_CACHE;

let extractor: FeatureExtractionPipeline | null = null;
async function model(): Promise<FeatureExtractionPipeline> {
  // Typage simplifié : la signature générique de pipeline() est trop lourde pour TypeScript
  const load = pipeline as unknown as (task: string, model: string, opts: { dtype: string; revision?: string }) => Promise<FeatureExtractionPipeline>;
  if (!extractor) extractor = await load("feature-extraction", currentModel, { dtype: "q8", revision: currentModel === MODEL ? REVISION : undefined });
  return extractor;
}

/** Empreintes normalisées (longueur 1) : le produit scalaire est la similarité cosinus */
export async function embed(texts: string[]): Promise<number[][]> {
  const m = await model();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const t = await m(texts.slice(i, i + BATCH).map((s) => currentPrefix + s), { pooling: "mean", normalize: true });
    out.push(...(t.tolist() as number[][]));
  }
  return out;
}

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
/** Format texte de pgvector, arrondi pour alléger l'envoi (la base stocke en demi-précision) */
const toVector = (v: number[]) => `[${v.map((x) => x.toFixed(5)).join(",")}]`;

/**
 * Essai sans écriture : compare des modèles sur de vrais cas.
 * - Paires « même événement » : deux articles de titres différents rangés dans la même news (souvent deux langues).
 * - Paires au hasard : deux articles de news différentes.
 * - Une question d'exemple : les 5 news les plus proches.
 */
async function dryRun() {
  const rows = must(
    await db()
      .from("clusters")
      .select("id, title, title_fr, articles(title, excerpt)")
      .gt("source_count", 1)
      .order("first_seen_at", { ascending: false })
      .limit(400),
    "lecture des news",
  ) as { id: number; title: string; title_fr: string | null; articles: { title: string; excerpt: string | null }[] }[];
  const same: [string, string][] = [];
  for (const r of rows) {
    const t = [...new Set(r.articles.map((a) => a.title.trim()))];
    if (t.length >= 2) same.push([t[0], t[1]]);
  }
  const pick = same.slice(0, 120);
  const rand: [string, string][] = pick.map((p, i) => [p[0], pick[(i + 37) % pick.length][1]]);
  const corpus = rows.slice(0, 300).map((r) => r.title_fr || r.title);
  const question = "Quand sort le prochain grand modèle d'OpenAI ?";
  for (const name of (process.env.EMBED_MODELS ?? MODEL).split(",")) {
    extractor = null;
    currentModel = name;
    currentPrefix = name.includes("e5") ? "query: " : "";
    const t0 = Date.now();
    const sim = async (pairs: [string, string][]) => {
      const a = await embed(pairs.map((p) => p[0]));
      const b = await embed(pairs.map((p) => p[1]));
      return a.map((v, i) => dot(v, b[i]));
    };
    const s1 = await sim(pick);
    const s0 = await sim(rand);
    // Part des paires « même événement » mieux notées qu'une paire au hasard (1 = parfait, 0,5 = au hasard)
    let win = 0;
    for (const x of s1) for (const y of s0) win += x > y ? 1 : x === y ? 0.5 : 0;
    const auc = win / (s1.length * s0.length);
    const sorted0 = [...s0].sort((x, y) => y - x);
    const cut = sorted0[Math.floor(sorted0.length * 0.02)];
    const recall = s1.filter((x) => x > cut).length / s1.length;
    const med = (v: number[]) => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)].toFixed(3);
    console.log(`\n== ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    console.log(`${pick.length} paires même événement, médiane ${med(s1)} ; au hasard, médiane ${med(s0)}`);
    console.log(`Séparation (AUC) ${auc.toFixed(3)} ; au seuil qui laisse passer 2 % des paires au hasard (${cut.toFixed(3)}), ${(recall * 100).toFixed(0)} % des vraies paires trouvées`);
    const [q] = await embed([question]);
    const docs = await embed(corpus);
    const top = docs.map((v, i) => [dot(q, v), i] as const).sort((x, y) => y[0] - x[0]).slice(0, 5);
    console.log(`Question « ${question} » :`);
    for (const [s, i] of top) console.log(`  ${s.toFixed(3)}  ${corpus[i].slice(0, 100)}`);
  }
}

/** Un passage complet ; journalisé dans runs (kind « embed ») par run(), succès ou échec */
async function run() {
  const started = new Date().toISOString();
  const stats: Record<string, number> = {};
  let failure: unknown = null;
  try {
    await runSteps(stats);
  } catch (e) {
    failure = e;
  } finally {
    // Le site en tire le témoin des empreintes (dernier passage réussi). Isolé : ne masque pas l'erreur du calcul
    try {
    const { error } = await db()
      .from("runs")
      .insert({
        kind: "embed",
        status: failure ? "error" : "ok",
        started_at: started,
        finished_at: new Date().toISOString(),
        summary: { ...stats, ...(failure ? { error: (failure instanceof Error ? failure.message : String(failure)).slice(0, 500) } : {}) },
      });
    if (error) console.warn(`Journal des empreintes non écrit : ${error.message}`);
    } catch (e) {
      console.warn(`Journal des empreintes non écrit : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (failure) throw failure;
}

async function runSteps(stats: Record<string, number>) {
  const t0 = Date.now();
  // Purge d'abord : un échec du calcul ne doit pas laisser grossir la table
  // 35 jours : l'archive d'un jour se fait vers le 31e, une empreinte retirée ensuite rendrait la news différente de son archive
  const purged = must(await db().rpc("embedding_purge", { p_days: 35 }), "purge des anciennes empreintes") as number;
  // Texte demandé par l'interrupteur (0065) : 'src' (origine) ou 'fr' ; la base choisit le texte, on ne fait que le noter
  const mode = (await db().rpc("embedding_text_mode")).data as string | null;
  let done = 0;
  let saved = 0;
  let links = 0;
  // Chaque appel relit toutes les news de 30 jours (0,8 s au calme, 10 s base chargée) : le moins d'appels possible.
  // On s'arrête quand plus rien n'est à calculer, ou dès qu'une page revient incomplète
  // (1 000 lignes : plafond d'une réponse de l'API)
  const PAGE = 1000;
  for (let round = 0; round < 20 && done < MAX_PER_RUN; round++) {
    const limit = Math.min(PAGE, MAX_PER_RUN - done);
    const todo = must(
      await db().rpc("embedding_todo", { p_model: MODEL, p_limit: limit }),
      "news à traiter",
    ) as { id: number; txt: string | null; src_hash: string }[];
    if (!todo.length) break;
    // txt null : texte inchangé, déjà marqué vu par la base
    const work = todo.filter((r): r is { id: number; txt: string; src_hash: string } => r.txt != null);
    for (let i = 0; i < work.length; i += SAVE_EVERY) {
      const part = work.slice(i, i + SAVE_EVERY);
      const vecs = await embed(part.map((r) => r.txt));
      const items = part.map((r, k) => ({ id: r.id, embedding: toVector(vecs[k]), src_hash: r.src_hash }));
      saved += must(await db().rpc("embedding_save", { p_model: MODEL, p_items: items }), "enregistrement des empreintes") as number;
    }
    done += work.length;
    if (todo.length < limit) break;
  }
  // Idée 18 : chaque empreinte nouvelle ou recalculée est reliée à ses voisines (rejouable après une panne),
  // les liens orphelins sont retirés, puis le bilan des émetteurs est recalculé sur 30 jours
  // Petits lots : une recherche de voisines va de 1 à 40 ms selon la charge de la base
  const LINK_PAGE = 200;
  for (let round = 0; round < 50; round++) {
    const n = must(await db().rpc("semantic_links_link", { p_min: LINK_MIN, p_limit: LINK_PAGE }), "liens de sens") as number;
    if (!n) break;
    links += n;
  }
  // Idée 14 : empreinte des questions nouvelles ou corrigées, puis présélection des news proches
  const qTodo = must(await db().rpc("questions_to_embed", { p_model: MODEL }), "questions à calculer") as { id: number; txt: string; src_hash: string }[];
  if (qTodo.length) {
    const vecs = await embed(qTodo.map((q) => q.txt));
    const items = qTodo.map((q, k) => ({ id: q.id, embedding: toVector(vecs[k]), src_hash: q.src_hash }));
    must(await db().rpc("question_embedding_save", { p_model: MODEL, p_items: items }), "enregistrement des questions");
  }
  const candidates = must(
    await db().rpc("question_candidates_refresh", { p_model: MODEL, p_min: QUESTION_MIN, p_daily: QUESTION_DAILY }),
    "présélection des questions",
  ) as number;
  const unlinked = must(await db().rpc("semantic_links_purge"), "purge des liens de sens") as number;
  // Bilan des émetteurs : 30 jours recalculés, plus de 8 s depuis le 10/12 (délai permis aux appels par l'API, job en
  // échec presque chaque heure). Dans le workflow, il passe à part par la base directe (délai 90 s) : EMBED_TRACK_SEPARE=1
  const tracked = process.env.EMBED_TRACK_SEPARE === "1"
    ? "à part"
    : (must(await db().rpc("source_track_refresh"), "bilan des émetteurs") as number);
  Object.assign(stats, { done, saved, purged, links, unlinked, ...(typeof tracked === "number" ? { tracked } : {}), questions: qTodo.length, candidates, text_fr: mode === "fr" ? 1 : 0 });
  console.log(
    `${done} empreinte(s) calculée(s) (texte ${mode === "fr" ? "français dès la notation" : "d'origine"}), ${saved} enregistrée(s), ${purged} purgée(s) ; ${links} news reliée(s), ${unlinked} lien(s) orphelin(s) retiré(s) ; bilan des émetteurs ${typeof tracked === "number" ? `: ${tracked}` : "fait à part"} ; ${qTodo.length} question(s) calculée(s), ${candidates} news présélectionnée(s), en ${((Date.now() - t0) / 1000).toFixed(1)} s`,
  );
}

if (process.argv[1]?.endsWith("embed.ts")) {
  (process.env.EMBED_DRY === "1" ? dryRun() : run()).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
