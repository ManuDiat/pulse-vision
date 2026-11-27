import Link from "next/link";
import { cookies } from "next/headers";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";

export const dynamic = "force-dynamic";

const SORTS = { recent: "Récent", pourmoi: "Pour moi", pertinence: "Pertinence", popularite: "Popularité" } as const;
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
  // Filtres communs à toutes les requêtes du fil
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filtered = <Q extends { gte: any; gt: any; eq: any; or: any }>(q: Q): Q => {
    let r = q.gte("latest_at", since).gt("source_count", 0);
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

  const [{ rows, error }, { data: categories }, { data: lastRun }, { data: lastOk }, { count: failing }] = await Promise.all([
    loadClusters(),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    supabase.from("runs").select("finished_at, status").eq("kind", "collect").order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase
      .from("runs")
      .select("finished_at")
      .eq("kind", "collect")
      .in("status", ["ok", "partial"])
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("sources").select("id", { count: "exact", head: true }).eq("active", true).eq("last_status", "error"),
  ]);

  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);
  // Le retard se mesure depuis la dernière collecte réussie, pas la dernière tentative
  const lastAt = lastOk?.finished_at ? new Date(lastOk.finished_at) : null;
  const stale = !lastAt || Date.now() - lastAt.getTime() > STALE_HOURS * 3600_000;
  const lastFailed = lastRun?.status === "error";

  return (
    <div className="space-y-5">
      {stale && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          {lastAt
            ? `Aucune collecte réussie depuis plus de ${STALE_HOURS} h. Vérifie l'onglet Actions du repo GitHub.`
            : "Aucune collecte pour l'instant. Lance « Collecte des news » dans l'onglet Actions du repo GitHub."}
        </div>
      )}
      {lastFailed && !stale && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          La dernière collecte a échoué. Le fil date de la précédente collecte réussie.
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
              {hideSeen ? "Afficher le déjà vu" : "Nouveaux sujets"}
            </Link>
          )}
          {lastAt && (
            <span className="ml-auto text-xs">
              Dernière collecte réussie : {lastAt.toLocaleString("fr-FR", { timeZone: "Asia/Dubai" })}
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
