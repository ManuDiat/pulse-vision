// Prépare le travail de la tâche planifiée Claude : les news pas encore notées,
// les catégories, et les derniers retours d'Emmanuel comme exemples de ses goûts.
// Usage : npx tsx scripts/ai/pending.ts [fichier_sortie] [limite]
import { writeFileSync } from "node:fs";
import { db } from "../lib/db";

const out = process.argv[2] ?? "ai-pending.json";
const limit = Number(process.argv[3] ?? 80);
const supabase = db();

async function main() {
  const [{ data: categories }, { data: clusters, error }, { data: feedback }] = await Promise.all([
    supabase.from("categories").select("slug, name, description").eq("active", true).order("position"),
    supabase
      .from("clusters")
      .select(
        "id, title, popularity, source_count, published_at, category, articles(title, url, excerpt, points, comments, sources(name, reliability))",
      )
      .is("scored_at", null)
      .order("popularity", { ascending: false })
      .limit(limit),
    supabase
      .from("feedback")
      .select("verdict, created_at, clusters(title, title_fr, category)")
      .order("created_at", { ascending: false })
      .limit(60),
  ]);
  if (error) throw error;

  const payload = {
    generated_at: new Date().toISOString(),
    instructions: "Voir docs/tache-notation.md. Écrire les résultats dans ai-results.json puis lancer scripts/ai/apply.ts.",
    categories,
    taste_examples: (feedback ?? []).map((f) => ({
      verdict: f.verdict === 1 ? "intéressant" : "pas intéressant",
      // @ts-expect-error jointure simple
      title: f.clusters?.title_fr || f.clusters?.title,
      // @ts-expect-error jointure simple
      category: f.clusters?.category,
    })),
    items: (clusters ?? []).map((c) => ({
      id: c.id,
      title: c.title,
      popularity: c.popularity,
      source_count: c.source_count,
      published_at: c.published_at,
      suggested_category: c.category,
      articles: (c.articles as unknown as {
        title: string;
        url: string;
        excerpt: string | null;
        points: number;
        comments: number;
        sources: { name: string; reliability: number } | null;
      }[])
        .slice(0, 5)
        .map((a) => ({
          source: a.sources?.name,
          reliability: a.sources?.reliability,
          title: a.title,
          url: a.url,
          excerpt: a.excerpt,
          points: a.points,
          comments: a.comments,
        })),
    })),
  };
  writeFileSync(out, JSON.stringify(payload, null, 2));
  console.log(`${payload.items.length} news à noter écrites dans ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
