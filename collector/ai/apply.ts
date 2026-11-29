// Envoie les notes et résumés d'un lot. La base valide chaque entrée et refuse
// tout id qui n'appartient pas au lot réservé par pending.
// Usage : npm run apply -- [fichier_resultats] [fichier_lot]
// Plusieurs fichiers de résultats (notation en parallèle) : les séparer par des virgules,
// ex. npm run apply -- ai-results-1.json,ai-results-2.json ai-pending.json
import { readFileSync } from "node:fs";
import { must, publicDb } from "../lib/db";
import { logStep } from "../lib/steplog";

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
};
const KINDS = new Set(["annonce", "etude", "outil", "depot", "opinion", "tutoriel", "autre"]);
const HIDES = new Set(["promo", "spam", "vide"]);

function validate(
  raw: unknown,
  allowed: Set<number>,
  candidates: Map<number, Set<number>>,
  light: Set<number>,
  foreign: Set<number>,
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
    items: { id: number; light?: boolean; translate?: string; candidates?: { id: number }[] }[];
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
  const results = validate(raw, new Set(pending.items.map((i) => i.id)), candidates, light, foreign);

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
  const forScoring = results.filter((r) => !skipped.includes(r.id)).map(({ title_en: _t, summary_en: _s, ...rest }) => rest);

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
