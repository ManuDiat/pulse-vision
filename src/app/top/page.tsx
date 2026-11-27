import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";

export const dynamic = "force-dynamic";

const TOP_COUNT = 10;
const TOP_HOURS = 24;

/** Les 10 news les plus pertinentes des dernières 24 h (déjà notées, hors 👎). */
export default async function Top() {
  await requireAuth();
  const supabase = db();
  const since = new Date(Date.now() - TOP_HOURS * 3600_000).toISOString();
  const [{ data, error }, { data: categories }] = await Promise.all([
    supabase
      .from("clusters")
      .select(CLUSTER_SELECT)
      .gte("latest_at", since)
      .gt("source_count", 0)
      .not("scored_at", "is", null)
      .or("verdict.is.null,verdict.eq.1")
      .order("relevance", { ascending: false, nullsFirst: false })
      .order("popularity", { ascending: false })
      .order("id", { ascending: false })
      .limit(TOP_COUNT),
    supabase.from("categories").select("slug, name"),
  ]);
  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const list = (data ?? []) as unknown as Cluster[];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Top du jour</h1>
        <p className="text-sm text-neutral-500">
          Les {TOP_COUNT} news les plus pertinentes pour toi sur les dernières {TOP_HOURS} h, mises à jour à chaque notation.
        </p>
      </div>
      {error && <p className="text-red-400">Erreur de lecture de la base : {error.message}</p>}
      {list.length === 0 && !error && (
        <p className="py-16 text-center text-neutral-500">Aucune news notée sur les dernières {TOP_HOURS} h pour l&apos;instant.</p>
      )}
      <ol className="grid gap-3">
        {list.map((c, i) => (
          <li key={c.id} className="flex gap-3">
            <span className="w-6 shrink-0 pt-4 text-right text-lg font-semibold tabular-nums text-violet-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <NewsCard c={c} categoryName={c.category ? catName.get(c.category) : undefined} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
