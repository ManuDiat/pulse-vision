// Journal local des étapes de la notation, pour le suivi de consommation (npm run usage -- record).
// Chaque préparation et chaque envoi ajoute une ligne à ai-usage-log.jsonl : étape, sens (entrée lue par
// l'IA ou sortie écrite par l'IA), nombre d'éléments (pour un envoi : ceux acceptés) et taille du fichier,
// avec l'identifiant de la session pour ne compter que les étapes du passage en cours. Le fichier n'est pas suivi par git.
import { appendFileSync, readFileSync, statSync } from "node:fs";

export const STEP_LOG = "ai-usage-log.jsonl";

/** N'interrompt jamais la notation : une erreur de journal est ignorée. */
export function logStep(step: string, dir: "in" | "out", files: string, done?: number) {
  try {
    let bytes = 0;
    let items = 0;
    for (const f of files.split(",").map((s) => s.trim()).filter(Boolean)) {
      bytes += statSync(f).size;
      const data = JSON.parse(readFileSync(f, "utf8")) as unknown;
      if (Array.isArray(data)) items += data.length;
      else if (data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items)) items += (data as { items: unknown[] }).items.length;
    }
    const session = process.env.CLAUDE_CODE_SESSION_ID ?? null;
    appendFileSync(STEP_LOG, JSON.stringify({ session, step, dir, items: done ?? items, bytes, at: new Date().toISOString() }) + "\n");
  } catch {
    /* journal facultatif */
  }
}

/** Compteurs libres d'une étape (ex. écarts entre Haiku et Sonnet), additionnés par le relevé de consommation */
export function logStats(step: string, stats: Record<string, number>) {
  try {
    const session = process.env.CLAUDE_CODE_SESSION_ID ?? null;
    appendFileSync(STEP_LOG, JSON.stringify({ session, step, dir: "stats", stats, at: new Date().toISOString() }) + "\n");
  } catch {
    /* journal facultatif */
  }
}
