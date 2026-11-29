// Envoie les notes et résumés d'un lot. La base valide chaque entrée et refuse
// tout id qui n'appartient pas au lot réservé par pending.
// Usage : npm run apply -- [fichier_resultats] [fichier_lot]
// Plusieurs fichiers de résultats (notation en parallèle) : les séparer par des virgules,
// ex. npm run apply -- ai-results-1.json,ai-results-2.json ai-pending.json
import { readFileSync } from "node:fs";
import { must, publicDb } from "../lib/db";
import { logStep } from "../lib/steplog";
import { EXTRA_KEYS, EXTRA_MAX_BYTES, EXTRA_RULES, jsonbBytes, withTimeout } from "./fields";

const resultsFile = process.argv[2] ?? "ai-results.json";
const pendingFile = process.argv[3] ?? "ai-pending.json";

type Result = {
  id: number;
  category: string | null;
  /** Lien avec le profil d'Emmanuel et ce que la lecture apporte (0 à 3 chacun) ; la base en tire la pertinence */
  fit?: number;
  value?: number;
  /** Ancien barème (0-100), facultatif : gardé quelques jours pour comparer */
  relevance?: number | null;
  title_fr: string;
  summary_fr?: string | null;
  why_fr?: string | null;
  reason?: string;
  kind?: string | null;
  hide?: string | null;
  same_event_as?: number | null;
  /** News étrangère (translate dans le lot) : traduction anglaise, affichée par défaut sur le site */
  title_en?: string | null;
  summary_en?: string | null;
  /** Titre coupé (cut_title dans le lot) : titre complet dans la langue d'origine */
  title_full?: string | null;
  /** Paquets 1a, 1b, 1c (vues, pas la note) : facultatifs pour un post X seul, attendus sinon */
  actors?: unknown;
  places?: unknown;
  deadlines?: unknown;
  status?: unknown;
  tone?: unknown;
  certainty?: unknown;
  compass?: unknown;
  doc_lang?: unknown;
  money?: unknown;
  product?: unknown;
};
const KINDS = new Set(["annonce", "etude", "outil", "depot", "opinion", "tutoriel", "autre"]);
const HIDES = new Set(["promo", "spam", "vide"]);

/** Les champs des paquets présents dans un résultat (null et [] explicites compris), ou null s'il n'en a aucun. */
function extraOf(o: Record<string, unknown>): Record<string, unknown> | null {
  const x: Record<string, unknown> = {};
  for (const k of EXTRA_KEYS) if (k in o) x[k] = o[k];
  return Object.keys(x).length ? x : null;
}

/**
 * Champs des paquets d'un résultat, nettoyés : un champ mal formé est retiré (avertissement), jamais bloquant.
 * Pour une news non légère, les clés absentes sont signalées.
 */
function cleanExtra(o: Record<string, unknown>, isLight: boolean, warn: (m: string) => void): Record<string, unknown> | null {
  const x = extraOf(o);
  const id = String(o.id);
  if (!isLight) {
    const missing = EXTRA_KEYS.filter((k) => !(k in o));
    if (missing.length) warn(`news ${id} : champs des paquets absents (${missing.join(", ")})`);
  }
  if (!x) return null;
  for (const k of EXTRA_KEYS) {
    if (!(k in x)) continue;
    const [ok, shape] = EXTRA_RULES[k];
    if (!ok(x[k])) {
      warn(`news ${id} : ${k} retiré (attendu : ${shape})`);
      delete x[k];
    }
  }
  if (jsonbBytes(x) > EXTRA_MAX_BYTES) {
    warn(`news ${id} : champs des paquets retirés (plus de ${EXTRA_MAX_BYTES} octets)`);
    return null;
  }
  return Object.keys(x).length ? x : null;
}

/** Envoie les champs des paquets ; ne lève jamais : tout échec devient un avertissement. */
async function sendExtras(token: string, batch: string, toScore: Result[], light: Set<number>) {
  const warnings: string[] = [];
  try {
    const extras = toScore.flatMap((r) => {
      const ai_extra = cleanExtra(r as unknown as Record<string, unknown>, light.has(r.id), (m) => warnings.push(m));
      return ai_extra ? [{ id: r.id, ai_extra }] : [];
    });
    if (extras.length) {
      const res = await withTimeout(
        publicDb().rpc("scoring_apply_extra", { p_token: token, p_batch: batch, p_items: extras }),
        20_000,
        "champs des paquets",
      );
      if (res.error) throw new Error(res.error.message);
      const d = res.data as { saved?: unknown; rejected?: unknown; rejected_count?: unknown } | null;
      if (!d || typeof d.saved !== "number" || !Array.isArray(d.rejected)) throw new Error("réponse inattendue de la base");
      console.log(`Champs des paquets enregistrés pour ${d.saved} news sur ${extras.length}.`);
      for (const r of d.rejected as { item?: unknown; error?: unknown }[]) warnings.push(`refusé par la base : ${String(r?.error)} (${String(r?.item)})`);
      const count = typeof d.rejected_count === "number" ? d.rejected_count : d.rejected.length;
      if (count > d.rejected.length) warnings.push(`… et ${count - d.rejected.length} autres refus`);
    }
  } catch (e) {
    warnings.push(`champs des paquets non enregistrés (${e instanceof Error ? e.message : String(e)})`);
  }
  if (warnings.length) {
    console.warn("Avertissements sur les champs des paquets (la notation continue, rien à corriger pour elle) :");
    for (const w of warnings) console.warn(`- ${w}`);
  }
}

function validate(
  raw: unknown,
  allowed: Set<number>,
  candidates: Map<number, Set<number>>,
  light: Set<number>,
  foreign: Set<number>,
  cut: Set<number> = new Set(),
): Result[] {
  if (!Array.isArray(raw)) throw new Error("ai-results.json doit contenir un tableau JSON.");
  const errors: string[] = [];
  raw.forEach((r, i) => {
    const where = `entrée ${i}`;
    if (typeof r !== "object" || r === null) return errors.push(`${where} : pas un objet`);
    const o = r as Record<string, unknown>;
    if (!Number.isInteger(o.id) || !allowed.has(o.id as number)) errors.push(`${where} : id ${String(o.id)} absent du lot`);
    const note = (v: unknown) => v === 0 || v === 1 || v === 2 || v === 3;
    if (!note(o.fit)) errors.push(`${where} : fit doit valoir 0, 1, 2 ou 3`);
    if (!note(o.value)) errors.push(`${where} : value doit valoir 0, 1, 2 ou 3`);
    if (o.relevance !== undefined && o.relevance !== null && (typeof o.relevance !== "number" || o.relevance < 0 || o.relevance > 100))
      errors.push(`${where} : relevance invalide`);
    if (typeof o.title_fr !== "string" || !o.title_fr.trim() || o.title_fr.length > 300) errors.push(`${where} : title_fr invalide`);
    // Post X seul (light) : résumé facultatif, sauf s'il est étranger (le site montre alors sa traduction)
    const isForeign = foreign.has(o.id as number);
    const optional = light.has(o.id as number) && !isForeign && (o.summary_fr === undefined || o.summary_fr === null);
    if (!optional && (typeof o.summary_fr !== "string" || !o.summary_fr.trim() || o.summary_fr.length > 2000))
      errors.push(`${where} : summary_fr invalide`);
    if (isForeign) {
      if (typeof o.title_en !== "string" || !o.title_en.trim() || o.title_en.length > 300) errors.push(`${where} : title_en invalide (news à traduire)`);
      if (typeof o.summary_en !== "string" || !o.summary_en.trim() || o.summary_en.length > 2000)
        errors.push(`${where} : summary_en invalide (news à traduire)`);
    } else if ((o.title_en ?? null) !== null || (o.summary_en ?? null) !== null) {
      errors.push(`${where} : title_en et summary_en seulement pour une news à traduire`);
    }
    if (o.title_full !== undefined && o.title_full !== null) {
      if (!cut.has(o.id as number)) errors.push(`${where} : title_full seulement pour une news au titre coupé (cut_title)`);
      else if (typeof o.title_full !== "string" || !o.title_full.trim() || o.title_full.length > 300) errors.push(`${where} : title_full invalide`);
    }
    if (o.why_fr !== undefined && o.why_fr !== null && (typeof o.why_fr !== "string" || o.why_fr.length > 400))
      errors.push(`${where} : why_fr invalide`);
    if (o.category !== null && typeof o.category !== "string") errors.push(`${where} : category invalide`);
    if (o.reason !== undefined && o.reason !== null && typeof o.reason !== "string") errors.push(`${where} : reason invalide`);
    if (o.kind !== undefined && o.kind !== null && !KINDS.has(o.kind as string)) errors.push(`${where} : kind invalide`);
    if (o.hide !== undefined && o.hide !== null && !HIDES.has(o.hide as string)) errors.push(`${where} : hide invalide`);
    if (o.same_event_as !== undefined && o.same_event_as !== null && !candidates.get(o.id as number)?.has(o.same_event_as as number))
      errors.push(`${where} : same_event_as doit être l'id d'un de ses candidates`);
  });
  if (errors.length) throw new Error("Résultats refusés :\n" + errors.join("\n"));
  return raw as Result[];
}

async function main() {
  const token = process.env.SCORER_TOKEN;
  if (!token) throw new Error("Il manque SCORER_TOKEN dans l'environnement.");
  const pending = JSON.parse(readFileSync(pendingFile, "utf8")) as {
    batch_id: string;
    items: { id: number; light?: boolean; translate?: string; cut_title?: string; candidates?: { id: number }[] }[];
  };
  const candidates = new Map(pending.items.map((i) => [i.id, new Set((i.candidates ?? []).map((c) => c.id))]));
  const light = new Set(pending.items.filter((i) => i.light).map((i) => i.id));
  const raw = resultsFile.split(",").flatMap((f) => {
    const part = JSON.parse(readFileSync(f.trim(), "utf8")) as unknown;
    if (!Array.isArray(part)) throw new Error(`${f} doit contenir un tableau JSON.`);
    return part;
  });
  const seen = new Set<number>();
  for (const r of raw as { id?: number }[]) {
    if (typeof r?.id === "number" && seen.has(r.id)) throw new Error(`id ${r.id} présent deux fois dans les résultats.`);
    if (typeof r?.id === "number") seen.add(r.id);
  }
  const foreign = new Set(pending.items.filter((i) => i.translate).map((i) => i.id));
  const cut = new Set(pending.items.filter((i) => i.cut_title).map((i) => i.id));
  const results = validate(raw, new Set(pending.items.map((i) => i.id)), candidates, light, foreign, cut);

  // Traductions anglaises d'abord : elles ne sont acceptées que tant que la news n'est pas notée.
  // Une news étrangère dont la traduction est refusée n'est pas notée : elle revient au passage suivant.
  const en = results.filter((r) => foreign.has(r.id)).map((r) => ({ id: r.id, title_en: r.title_en, summary_en: r.summary_en }));
  const translated = new Set<number>();
  if (en.length) {
    const tr = must(
      await publicDb().rpc("scoring_apply_en", { p_token: token, p_batch: pending.batch_id, p_items: en }),
      "enregistrement des traductions anglaises",
    ) as { translated: number; ids: number[]; rejected: { item: string; error: string }[] };
    for (const id of tr.ids ?? []) translated.add(Number(id));
    console.log(`${tr.translated} news traduites en anglais.`);
    if (tr.rejected.length) {
      console.log("Traductions refusées par la base (ces news ne sont pas notées, elles reviendront) :");
      for (const r of tr.rejected) console.log(`- ${r.error} (${r.item})`);
    }
  }
  const skipped = results.filter((r) => foreign.has(r.id) && !translated.has(r.id)).map((r) => r.id);
  const toScore = results.filter((r) => !skipped.includes(r.id));

  // Titres complets des news au titre coupé : avant scoring_apply (acceptés seulement pour une news non notée).
  // Jamais bloquant : sans titre complet, le site coupe proprement au mot entier.
  const full = toScore.filter((r) => typeof r.title_full === "string" && r.title_full.trim()).map((r) => ({ id: r.id, title_full: r.title_full }));
  if (full.length) {
    const t = await publicDb().rpc("scoring_apply_title", { p_token: token, p_batch: pending.batch_id, p_items: full });
    if (t.error) console.warn(`Titres complets non enregistrés (${t.error.message}) : le site coupera proprement.`);
    else {
      const out = t.data as { saved: number; rejected: { item: string; error: string }[] };
      console.log(`${out.saved} titres complets enregistrés.`);
      for (const r of out.rejected ?? []) console.warn(`- titre refusé : ${r.error} (${r.item})`);
    }
  }

  // Champs des paquets 1a, 1b, 1c (vues, pas la note) : envoyés avant scoring_apply, car la base ne les
  // accepte que pour une news du lot encore non notée (comme les traductions). Jamais bloquant pour la notation.
  await sendExtras(token, pending.batch_id, toScore, light);

  const forScoring = toScore.map((r) => {
    const rest: Record<string, unknown> = { ...r };
    for (const k of ["title_en", "summary_en", "title_full", ...EXTRA_KEYS]) delete rest[k];
    return rest;
  });

  const res = must(
    await publicDb().rpc("scoring_apply", { p_token: token, p_batch: pending.batch_id, p_results: forScoring }),
    "enregistrement des notes",
  ) as { scored: number; merged?: number; merge_refused?: [number, number][]; rejected: { item: string; error: string }[]; remaining_in_batch: number };

  logStep("notation", "out", resultsFile, res.scored);
  console.log(`${res.scored} news notées, ${res.merged ?? 0} rattachées à une news existante, ${res.remaining_in_batch} restantes dans le lot.`);
  // Une fusion refusée n'est pas une erreur : la news reste à part (avis déjà donné, trop éloignée…)
  if (res.merge_refused?.length) console.log(`Fusions laissées de côté : ${res.merge_refused.map(([a, b]) => `${a}→${b}`).join(", ")}`);
  if (res.rejected.length) {
    console.log("Refusées par la base :");
    for (const r of res.rejected) console.log(`- ${r.error} (${r.item})`);
    process.exit(2);
  }
  if (skipped.length) {
    console.log(`News étrangères non notées faute de traduction acceptée : ${skipped.join(", ")}`);
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
