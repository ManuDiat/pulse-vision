// Essai temporaire (idée 14) : à quel point une question posée ressemble-t-elle aux news qui y répondent ?
// Compare quelques questions d'exemple aux empreintes des 7 derniers jours, sans rien écrire.
// Sert à choisir le seuil et à compter combien de news par jour passeraient par l'IA de notation.
import { embed } from "./embed";
import { db, must } from "../lib/db";

const QUESTIONS = [
  "Quand sort le prochain grand modèle d'OpenAI ?",
  "Les quotas de Claude Code vont-ils changer ?",
  "Qui rachète qui dans la robotique ?",
  "Où en est l'application de l'AI Act européen ?",
  "Quels nouveaux robots humanoïdes sont annoncés ?",
  "Nvidia va-t-il pouvoir vendre ses puces en Chine ?",
];
const parse = (s: string) => JSON.parse(s) as number[];
const dot = (a: number[], b: number[]) => a.reduce((t, x, i) => t + x * b[i], 0);

async function main() {
  type Row = { cluster_id: number; embedding: string; clusters: { first_at: string | null; title: string; title_fr: string | null; ai_hidden: string | null } | null };
  const rows: Row[] = [];
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  for (let from = 0; ; from += 1000) {
    const page = must(
      await db().from("cluster_embeddings").select("cluster_id, embedding, clusters!inner(first_at, title, title_fr, ai_hidden)").gte("clusters.first_at", since).range(from, from + 999),
      "empreintes",
    ) as unknown as Row[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const docs = rows.filter((r) => r.clusters && !r.clusters.ai_hidden).map((r) => ({ id: r.cluster_id, v: parse(r.embedding), t: r.clusters!.title_fr || r.clusters!.title, at: Date.parse(r.clusters!.first_at ?? "") }));
  const days = Math.max(1, (Date.now() - Math.min(...docs.map((d) => d.at).filter(Number.isFinite))) / 86400_000);
  console.log(`${docs.length} news sur ${days.toFixed(1)} jours`);
  const qv = await embed(QUESTIONS);
  for (let i = 0; i < QUESTIONS.length; i++) {
    const sims = docs.map((d) => ({ s: dot(qv[i], d.v), d })).sort((a, b) => b.s - a.s);
    const at = (x: number) => sims.filter((e) => e.s >= x).length;
    console.log(`\n== ${QUESTIONS[i]}`);
    console.log(`par jour : >=0,80 ${(at(0.8) / days).toFixed(1)} · >=0,82 ${(at(0.82) / days).toFixed(1)} · >=0,84 ${(at(0.84) / days).toFixed(1)} · >=0,86 ${(at(0.86) / days).toFixed(1)} · >=0,88 ${(at(0.88) / days).toFixed(1)}`);
    for (const e of sims.slice(0, 15)) console.log(`  ${e.s.toFixed(3)}  ${e.d.t.slice(0, 110)}`);
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
