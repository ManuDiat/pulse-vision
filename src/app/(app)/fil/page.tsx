import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { FilterSelect } from "@/components/FilterSelect";

export const dynamic = "force-dynamic";

const SORTS = { recent: "Récent", pourmoi: "Pour moi", pertinence: "Pertinence", popularite: "Popularité" } as const;
const PERIOD_LABELS: Record<Period, string> = { "1h": "Dernière heure", "6h": "6 dernières heures", "24h": "24 heures", "72h": "72 heures" };
// Fenêtre en heures, sur la date de la publication la plus récente du sujet
const PERIODS = { "1h": 1, "6h": 6, "24h": 24, "72h": 72 } as const;
const DEFAULT_PERIOD: Period = "6h";
const PAGE_SIZE = 40;
const MAX_AGE_HOURS = 72;
type Sort = keyof typeof SORTS;
type Period = keyof typeof PERIODS;
type Params = { cat?: string; tri?: string; periode?: string; masquer?: string; vus?: string; page?: string };

const pick = <T extends object>(obj: T, key: string | undefined, fallback: keyof T): keyof T =>
  key !== undefined && Object.hasOwn(obj, key) ? (key as keyof T) : fallback;

/**
 * Tri « Pour moi » : surtout la pertinence, puis la reprise et la fraîcheur (demi-vie 6 h).
 * Une news pas encore notée reçoit une pertinence neutre pour ne pas disparaître.
 */
function forMeScore(c: { relevance: number | null; popularity: number; latest_at: string }): number {
  const ageHours = Math.max(0, (Date.now() - new Date(c.latest_at).getTime()) / 3600_000);
  const fresh = 100 * 0.5 ** (ageHours / 6);
  return 0.6 * (c.relevance ?? 60) + 0.25 * c.popularity + 0.15 * fresh;
}

function href(p: Params, change: Partial<Params>) {
  const next: Params = { ...p, page: undefined, ...change };
  const qs = new URLSearchParams(
    Object.entries(next).filter(([, v]) => v !== undefined && v !== "") as [string, string][],
  );
  const s = qs.toString();
  return s ? `/fil?${s}` : "/fil";
}

export default async function Fil({ searchParams }: { searchParams: Promise<Params> }) {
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
  const maxAge = new Date(Date.now() - MAX_AGE_HOURS * 3600_000).toISOString();
  // Filtres communs à toutes les requêtes du fil
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filtered = <Q extends { gte: any; gt: any; eq: any; or: any }>(q: Q): Q => {
    // Fenêtre sur la dernière activité, mais jamais un sujet apparu il y a plus de 72 h
    let r = q.gte("latest_at", since).gte("first_at", maxAge).gt("source_count", 0);
    if (p.cat) r = r.eq("category", p.cat);
    if (hideDisliked) r = r.or("verdict.is.null,verdict.eq.1");
    if (hideSeen) r = r.gt("first_seen_at", prevIso);
    return r;
  };

  const loadClusters = async (): Promise<{ rows: Cluster[]; error: { message: string } | null }> => {
    if (sort === "pourmoi") {
      // Tri calculé : on classe d'abord des lignes légères, puis on charge la page demandée
      const { data, error } = await filtered(
        supabase.from("clusters").select("id, relevance, popularity, latest_at"),
      ).limit(3000);
      if (error) return { rows: [], error };
      const ranked = (data ?? [])
        .map((c) => ({ id: c.id as number, score: forMeScore(c) }))
        .sort((x, y) => y.score - x.score || y.id - x.id);
      const ids = ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE + 1).map((c) => c.id);
      if (!ids.length) return { rows: [], error: null };
      const full = await supabase.from("clusters").select(CLUSTER_SELECT).in("id", ids);
      if (full.error) return { rows: [], error: full.error };
      const byId = new Map(((full.data ?? []) as unknown as Cluster[]).map((c) => [c.id, c]));
      return { rows: ids.map((id) => byId.get(id)).filter((c): c is Cluster => !!c), error: null };
    }
    let q = filtered(supabase.from("clusters").select(CLUSTER_SELECT)).range(
      (page - 1) * PAGE_SIZE,
      page * PAGE_SIZE, // un de plus pour savoir s'il y a une page suivante
    );
    if (sort === "pertinence")
      q = q.order("relevance", { ascending: false, nullsFirst: false }).order("popularity", { ascending: false });
    else if (sort === "popularite") q = q.order("popularity", { ascending: false });
    else q = q.order("latest_at", { ascending: false });
    const { data, error } = await q.order("id", { ascending: false });
    return { rows: (data ?? []) as unknown as Cluster[], error };
  };

  const [{ rows, error }, { data: categories }, status] = await Promise.all([
    loadClusters(),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    getCollectStatus(),
  ]);

  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);
  const catLabel = p.cat ? catName.get(p.cat) : null;
  const chip = (active: boolean) =>
    `flex min-h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm transition ${
      active ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line text-muted hover:border-line-strong hover:text-fg"
    }`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <CollectAlerts s={status} />

      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h1 className="m-0 font-serif text-4xl font-bold">{catLabel ?? "Le fil"}</h1>
          {status.lastAt && <span className="text-[13px] text-subtle">Dernière collecte à {formatTime(status.lastAt)}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={href(p, { cat: undefined })} className={chip(!p.cat)} aria-current={!p.cat ? "page" : undefined}>
            Tout
          </Link>
          {(categories ?? []).map((c) => (
            <Link key={c.slug} href={href(p, { cat: c.slug })} className={chip(p.cat === c.slug)} aria-current={p.cat === c.slug ? "page" : undefined}>
              {c.name}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-muted">
          <FilterSelect
            label="Tri"
            value={sort}
            options={(Object.keys(SORTS) as Sort[]).map((s) => ({ value: s, label: SORTS[s], href: href(p, { tri: s }) }))}
          />
          <FilterSelect
            label="Période"
            value={period}
            options={(Object.keys(PERIODS) as Period[]).map((d) => ({ value: d, label: PERIOD_LABELS[d], href: href(p, { periode: d }) }))}
          />
          {prevIso && (
            <Link href={href(p, { vus: hideSeen ? undefined : "non" })} className={chip(hideSeen)} aria-pressed={hideSeen}>
              Nouveaux sujets
            </Link>
          )}
          <Link href={href(p, { masquer: hideDisliked ? "non" : undefined })} className="text-subtle hover:text-fg">
            {hideDisliked ? "Afficher les sujets écartés" : "Masquer les sujets écartés"}
          </Link>
        </div>
      </header>

      {error && <p className="text-rose-300">Erreur de lecture de la base : {error.message}</p>}
      {list.length === 0 && !error && (
        <p className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
          {hideSeen ? "Tu as tout vu depuis ta dernière visite." : "Aucune news pour ces filtres pour l'instant."}
        </p>
      )}
      <div>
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
        <nav className="flex justify-between text-sm" aria-label="Pages">
          {page > 1 ? <Link href={href(p, { page: String(page - 1) })} className="text-muted hover:text-fg">← Précédentes</Link> : <span />}
          {hasNext && <Link href={href(p, { page: String(page + 1) })} className="text-muted hover:text-fg">Suite →</Link>}
        </nav>
      )}
      {!hasNext && list.length > 0 && hideSeen && (
        <p className="text-center text-sm text-subtle">
          Tu as tout vu depuis ta dernière visite. <Link href={href(p, { vus: undefined })} className="text-accent hover:text-accent-fg">Afficher tous les sujets</Link>
        </p>
      )}
    </div>
  );
}
