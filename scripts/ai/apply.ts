// Enregistre les notes et résumés produits par la tâche planifiée Claude.
// Usage : npx tsx scripts/ai/apply.ts [fichier_entree]
// Format attendu : [{ "id": 123, "category": "llm", "relevance": 72,
//   "title_fr": "...", "summary_fr": "...", "reason": "..." }, ...]
import { readFileSync } from "node:fs";
import { db } from "../lib/db";

const input = process.argv[2] ?? "ai-results.json";
const supabase = db();

type Result = {
  id: number;
  category: string | null;
  relevance: number;
  title_fr: string;
  summary_fr: string;
  reason?: string;
};

async function main() {
  const results = JSON.parse(readFileSync(input, "utf8")) as Result[];
  const { data: cats } = await supabase.from("categories").select("slug");
  const valid = new Set((cats ?? []).map((c) => c.slug));

  let ok = 0;
  const problems: string[] = [];
  for (const r of results) {
    if (!Number.isInteger(r.id)) {
      problems.push(`id invalide : ${JSON.stringify(r).slice(0, 80)}`);
      continue;
    }
    const relevance = Math.max(0, Math.min(100, Math.round(Number(r.relevance))));
    const category = r.category && valid.has(r.category) ? r.category : null;
    const { error } = await supabase
      .from("clusters")
      .update({
        relevance,
        category,
        title_fr: r.title_fr?.slice(0, 300) ?? null,
        summary_fr: r.summary_fr?.slice(0, 2000) ?? null,
        ai_reason: r.reason?.slice(0, 500) ?? null,
        scored_at: new Date().toISOString(),
      })
      .eq("id", r.id);
    if (error) problems.push(`#${r.id} : ${error.message}`);
    else ok++;
  }
  await supabase.from("runs").insert({
    kind: "score",
    finished_at: new Date().toISOString(),
    summary: { scored: ok, problems },
  });
  console.log(`${ok} news notées.`);
  if (problems.length) console.log("Problèmes :\n" + problems.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
