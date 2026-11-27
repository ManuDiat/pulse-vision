import Link from "next/link";
import { db } from "@/lib/supabase";
import { NewsCard, type Cluster } from "@/components/NewsCard";

export const dynamic = "force-dynamic";

const SORTS = { pertinence: "Pertinence", popularite: "Popularité", recent: "Récent" } as const;
const PERIODS = { "24h": 1, "3j": 3, "7j": 7, "30j": 30 } as const;
type Sort = keyof typeof SORTS;
type Period = keyof typeof PERIODS;

type Params = { cat?: string; tri?: string; periode?: string; masquer?: string };

function href(p: Params, change: Partial<Params>) {
  const next = { ...p, ...change };
  const qs = new URLSearchParams(
    Object.entries(next).filter(([, v]) => v !== undefined && v !== "") as [string, string][],
  );
  const s = qs.toString();
  return s ? `/?${s}` : "/";
}

function Chip({ active, to, children }: { active: boolean; to: string; children: React.ReactNode }) {
  return (
    <Link
      href={to}
      className={`rounded-full border px-3 py-1 text-sm transition ${active ? "border-violet-500 bg-violet-500/15 text-violet-200" : "border-neutral-800 text-neutral-400 hover:border-neutral-600 hover:text-neutral-200"}`}
    >
      {children}
    </Link>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const sort: Sort = p.tri && p.tri in SORTS ? (p.tri as Sort) : "pertinence";
  const period: Period = p.periode && p.periode in PERIODS ? (p.periode as Period) : "3j";
  const hideDisliked = p.masquer !== "non";
  const supabase = db();

  const since = new Date(Date.now() - PERIODS[period] * 86400_000).toISOString();
  let q = supabase
    .from("clusters")
    .select(
      "id, title, title_fr, summary_fr, category, relevance, popularity, source_count, published_at, first_seen_at, scored_at, articles(url, title, discussion_url, points, comments, sources(name, reliability)), feedback(verdict)",
    )
    .gte("last_seen_at", since)
    .limit(80);
  if (p.cat) q = q.eq("category", p.cat);
  if (sort === "pertinence")
    q = q.order("relevance", { ascending: false, nullsFirst: false }).order("popularity", { ascending: false });
  else if (sort === "popularite") q = q.order("popularity", { ascending: false });
  else q = q.order("first_seen_at", { ascending: false });

  const [{ data: clusters, error }, { data: categories }, { data: lastRun }] = await Promise.all([
    q,
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    supabase.from("runs").select("finished_at").eq("kind", "collect").order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  let list = (clusters ?? []) as unknown as Cluster[];
  if (hideDisliked) list = list.filter((c) => c.feedback?.verdict !== -1);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Chip active={!p.cat} to={href(p, { cat: undefined })}>Tout</Chip>
          {(categories ?? []).map((c) => (
            <Chip key={c.slug} active={p.cat === c.slug} to={href(p, { cat: c.slug })}>
              {c.name}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-neutral-500">
          <div className="flex gap-2">
            {(Object.keys(SORTS) as Sort[]).map((s) => (
              <Chip key={s} active={sort === s} to={href(p, { tri: s })}>{SORTS[s]}</Chip>
            ))}
          </div>
          <div className="flex gap-2">
            {(Object.keys(PERIODS) as Period[]).map((d) => (
              <Chip key={d} active={period === d} to={href(p, { periode: d })}>{d}</Chip>
            ))}
          </div>
          <Link href={href(p, { masquer: hideDisliked ? "non" : undefined })} className="hover:text-neutral-300">
            {hideDisliked ? "Afficher les 👎" : "Masquer les 👎"}
          </Link>
          {lastRun?.finished_at && (
            <span className="ml-auto text-xs">
              Dernière collecte : {new Date(lastRun.finished_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}
            </span>
          )}
        </div>
      </div>

      {error && <p className="text-red-400">Erreur de lecture de la base : {error.message}</p>}
      {list.length === 0 && !error && (
        <p className="py-16 text-center text-neutral-500">Aucune news pour ces filtres pour l&apos;instant.</p>
      )}
      <div className="grid gap-3">
        {list.map((c) => (
          <NewsCard key={c.id} c={c} categoryName={c.category ? catName.get(c.category) : undefined} />
        ))}
      </div>
    </div>
  );
}
