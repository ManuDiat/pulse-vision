import Link from "next/link";
import { cookies } from "next/headers";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { NewsCard, type Cluster } from "@/components/NewsCard";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";

export const dynamic = "force-dynamic";

const SORTS = { recent: "Récent", pertinence: "Pertinence", popularite: "Popularité" } as const;
// Fenêtre en heures, sur la date de la publication la plus récente du sujet
const PERIODS = { "1h": 1, "6h": 6, "24h": 24, "72h": 72 } as const;
const DEFAULT_PERIOD: Period = "6h";
const PAGE_SIZE = 40;
const STALE_HOURS = 3;
type Sort = keyof typeof SORTS;
type Period = keyof typeof PERIODS;
type Params = { cat?: string; tri?: string; periode?: string; masquer?: string; vus?: string; page?: string };

const pick = <T extends object>(obj: T, key: string | undefined, fallback: keyof T): keyof T =>
  key !== undefined && Object.hasOwn(obj, key) ? (key as keyof T) : fallback;

function href(p: Params, change: Partial<Params>) {
  const next: Params = { ...p, page: undefined, ...change };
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
  await requireAuth();
  const p = await searchParams;
  const sort = pick(SORTS, p.tri, "recent") as Sort;
  const period = pick(PERIODS, p.periode, DEFAULT_PERIOD) as Period;
  const hideDisliked = p.masquer !== "non";
  const page = Math.max(1, Math.min(50, Number.parseInt(p.page ?? "1", 10) || 1));
  const supabase = db();
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const prevIso = prevVisit ? new Date(prevVisit).toISOString() : null;
  const hideSeen = p.vus === "non" && prevIso !== null;

  const since = new Date(Date.now() - PERIODS[period] * 3600_000).toISOString();
  let q = supabase
    .from("clusters")
    .select(
      "id, title, title_fr, summary_fr, category, relevance, popularity, source_count, published_at, first_seen_at, latest_at, scored_at, verdict, articles(url, excerpt, mentions(discussion_url, sources(name, reliability, kind)))",
    )
    .gte("latest_at", since)
    .gt("source_count", 0)
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE); // un de plus pour savoir s'il y a une page suivante
  if (p.cat) q = q.eq("category", p.cat);
  if (hideDisliked) q = q.or("verdict.is.null,verdict.eq.1");
  if (hideSeen) q = q.gt("first_seen_at", prevIso);
  if (sort === "pertinence")
    q = q.order("relevance", { ascending: false, nullsFirst: false }).order("popularity", { ascending: false });
  else if (sort === "popularite") q = q.order("popularity", { ascending: false });
  else q = q.order("latest_at", { ascending: false });
  q = q.order("id", { ascending: false });

  const [{ data: clusters, error }, { data: categories }, { data: lastRun }, { count: failing }] = await Promise.all([
    q,
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    supabase.from("runs").select("finished_at, status").eq("kind", "collect").order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("sources").select("id", { count: "exact", head: true }).eq("active", true).eq("last_status", "error"),
  ]);

  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const rows = (clusters ?? []) as unknown as Cluster[];
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);
  const lastAt = lastRun?.finished_at ? new Date(lastRun.finished_at) : null;
  const stale = !lastAt || Date.now() - lastAt.getTime() > STALE_HOURS * 3600_000;

  return (
    <div className="space-y-5">
      {stale && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          {lastAt
            ? `Aucune collecte depuis plus de ${STALE_HOURS} h. Vérifie l'onglet Actions du repo GitHub.`
            : "Aucune collecte pour l'instant. Lance « Collecte des news » dans l'onglet Actions du repo GitHub."}
        </div>
      )}
      {(failing ?? 0) > 0 && (
        <Link href="/reglages" className="block rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          {failing} source(s) en erreur à la dernière collecte : voir les Réglages.
        </Link>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Chip active={!p.cat} to={href(p, { cat: undefined })}>Tout</Chip>
          {(categories ?? []).map((c) => (
            <Chip key={c.slug} active={p.cat === c.slug} to={href(p, { cat: c.slug })}>{c.name}</Chip>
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
          {prevIso && (
            <Link href={href(p, { vus: hideSeen ? undefined : "non" })} className="hover:text-neutral-300">
              {hideSeen ? "Afficher le déjà vu" : "Seulement les nouvelles"}
            </Link>
          )}
          {lastAt && (
            <span className="ml-auto text-xs">
              Dernière collecte : {lastAt.toLocaleString("fr-FR", { timeZone: "Asia/Dubai" })}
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
          <NewsCard
            key={c.id}
            c={c}
            categoryName={c.category ? catName.get(c.category) : undefined}
            isNew={prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit}
          />
        ))}
      </div>

      {(page > 1 || hasNext) && (
        <div className="flex justify-between pt-2 text-sm">
          {page > 1 ? <Link href={href(p, { page: String(page - 1) })} className="text-neutral-400 hover:text-neutral-100">← Précédentes</Link> : <span />}
          {hasNext && <Link href={href(p, { page: String(page + 1) })} className="text-neutral-400 hover:text-neutral-100">Suite →</Link>}
        </div>
      )}
    </div>
  );
}
