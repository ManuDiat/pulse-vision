import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { FilterSelect } from "@/components/FilterSelect";
import { IconEmpty, IconError, IconFollow, IconNext, IconPrev } from "@/components/Icons";
import { getTopics, topicMap } from "@/lib/topics";
import { getSeries } from "@/lib/trends";
import { Sparkline } from "@/components/Trends";
import { FilCheckbox, FilLink, FilResults, FilTransition } from "@/components/FilTransition";

export const dynamic = "force-dynamic";

const SORTS = { recent: "Récent", pourmoi: "Pour moi", pertinence: "Pertinence", popularite: "Popularité" } as const;
const PERIOD_LABELS: Record<Period, string> = { "1h": "Dernière heure", "6h": "6 dernières heures", "24h": "24 heures", "72h": "72 heures" };
// Fenêtre en heures, sur la première apparition du sujet (publication, sinon repérage) :
// une vieille news reprise récemment n'est pas une news fraîche.
const PERIODS = { "1h": 1, "6h": 6, "24h": 24, "72h": 72 } as const;
const DEFAULT_PERIOD: Period = "6h";
const PAGE_SIZE = 40;
type Sort = keyof typeof SORTS;
type Period = keyof typeof PERIODS;
type Params = { sujet?: string; cat?: string; tri?: string; periode?: string; masquer?: string; vus?: string; origine?: string; page?: string };
// « Pépites X » : posts X sans article de presse (tips, infos de première main)
const ORIGINS = { tout: "Tout", news: "News", x: "Pépites X" } as const;
type Origin = keyof typeof ORIGINS;

const pick = <T extends object>(obj: T, key: string | undefined, fallback: keyof T): keyof T =>
  key !== undefined && Object.hasOwn(obj, key) ? (key as keyof T) : fallback;

/**
 * Tri « Pour moi » : surtout la pertinence, puis la reprise et la fraîcheur (demi-vie 6 h).
 * Une news pas encore notée reçoit une pertinence neutre pour ne pas disparaître.
 */
function forMeScore(c: { relevance: number | null; popularity: number; first_at: string }): number {
  const ageHours = Math.max(0, (Date.now() - new Date(c.first_at).getTime()) / 3600_000);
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
  const topics = await getTopics();
  const topic = p.sujet ? topics.find((t) => t.slug === p.sujet) ?? null : null;
  // Une page de sujet suivi montre tout ce qui le concerne : 72 h par défaut
  const period = pick(PERIODS, p.periode, topic ? "72h" : DEFAULT_PERIOD) as Period;
  const hideDisliked = p.masquer !== "non";
  const origin = pick(ORIGINS, p.origine, "tout") as Origin;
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
    let r = q.gte("first_at", since).gt("source_count", 0);
    if (p.sujet) r = r.eq("ft.topic_id", topic?.id ?? -1);
    if (p.cat) r = r.eq("category", p.cat);
    if (origin !== "tout") r = r.eq("x_only", origin === "x");
    if (hideDisliked) r = r.or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (hideSeen) r = r.gt("first_seen_at", prevIso);
    return r;
  };

  const loadClusters = async (): Promise<{ rows: Cluster[]; error: { message: string } | null }> => {
    if (sort === "pourmoi") {
      // Tri calculé : on classe d'abord des lignes légères, puis on charge la page demandée
      const { data, error } = await filtered(
        supabase.from("clusters").select((p.sujet ? "id, relevance, popularity, first_at, ft:cluster_topics!inner(topic_id)" : "id, relevance, popularity, first_at") as "id, relevance, popularity, first_at"),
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
    let q = filtered(supabase.from("clusters").select(p.sujet ? `${CLUSTER_SELECT}, ft:cluster_topics!inner(topic_id)` : CLUSTER_SELECT)).range(
      (page - 1) * PAGE_SIZE,
      page * PAGE_SIZE, // un de plus pour savoir s'il y a une page suivante
    );
    if (sort === "pertinence")
      q = q.order("relevance", { ascending: false, nullsFirst: false }).order("popularity", { ascending: false });
    else if (sort === "popularite") q = q.order("popularity", { ascending: false });
    else q = q.order("first_at", { ascending: false });
    const { data, error } = await q.order("id", { ascending: false });
    return { rows: (data ?? []) as unknown as Cluster[], error };
  };

  // Courbe par semaine sur une page de sujet, ou à défaut de thème
  const trend = topic ? (["topic", String(topic.id)] as const) : p.cat ? (["category", p.cat] as const) : null;
  const [{ rows, error }, { data: categories }, status, series] = await Promise.all([
    loadClusters(),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    getCollectStatus(),
    trend ? getSeries(trend[0], trend[1]) : Promise.resolve(null),
  ]);

  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);
  const catLabel = p.cat ? catName.get(p.cat) : null;
  const tMap = topicMap(topics);
  const chip = (active: boolean) =>
    `flex min-h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm transition ${
      active ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line text-muted hover:border-line-strong hover:text-fg"
    }`;

  const wider = period === "1h" ? "6h" : period === "6h" ? "24h" : period === "24h" ? "72h" : null;
  const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
  // Message de fin ou d'absence : dire quels filtres limitent la liste, et comment les lever
  const exits = [
    hideSeen && { label: "Afficher tous les sujets", href: href(p, { vus: undefined }) },
    wider && { label: `Élargir à ${PERIOD_LABELS[wider as Period].toLowerCase()}`, href: href(p, { periode: wider }) },
    p.cat && { label: "Tous les thèmes", href: href(p, { cat: undefined }) },
    origin !== "tout" && { label: "News et posts X", href: href(p, { origine: undefined }) },
    p.sujet && { label: "Quitter le sujet", href: href(p, { sujet: undefined, periode: undefined }) },
  ].filter(Boolean) as { label: string; href: string }[];
  const scope = `${origin === "x" ? "parmi les pépites X, " : ""}${topic ? `sur ${topic.name}, ` : ""}${catLabel ? `en ${catLabel}, ` : ""}sur ${period === "1h" ? "la dernière heure" : `les ${PERIODS[period]} dernières heures`}`;

  return (
    <FilTransition>
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <CollectAlerts s={status} />

      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-col gap-1">
            {topic && (
              <p className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-accent">
                <IconFollow size={16} />
                Sujet suivi
              </p>
            )}
            <h1 className="m-0 font-serif text-4xl font-bold">{topic?.name ?? catLabel ?? "Le fil"}</h1>
            {p.sujet && !topic && <p className="m-0 text-sm text-muted">Ce sujet n&apos;existe plus.</p>}
            {topic && (
              <Link href={`/archives?sujet=${encodeURIComponent(topic.slug)}`} className="w-fit text-sm text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                Voir la chronologie sur 90 jours
              </Link>
            )}
            {series && (topic || catLabel) && (
              <div className="mt-2">
                <Sparkline points={series} label={topic?.name ?? catLabel ?? ""} />
              </div>
            )}
          </div>
          {status.lastAt && <span className="text-[13px] text-subtle">Dernière collecte à {formatTime(status.lastAt)}</span>}
        </div>
        <div className="hidden flex-wrap gap-2 sm:flex">
          <FilLink href={href(p, { cat: undefined })} className={chip(!p.cat)} aria-current={!p.cat ? "page" : undefined}>
            Tout
          </FilLink>
          {(categories ?? []).map((c) => (
            <FilLink key={c.slug} href={href(p, { cat: c.slug })} className={chip(p.cat === c.slug)} aria-current={p.cat === c.slug ? "page" : undefined}>
              {c.name}
            </FilLink>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-muted">
          <FilterSelect
            className="sm:hidden"
            label="Thème"
            value={p.cat ?? ""}
            options={[
              { value: "", label: "Tous", href: href(p, { cat: undefined }) },
              ...(categories ?? []).map((c) => ({ value: c.slug, label: c.name, href: href(p, { cat: c.slug }) })),
            ]}
          />
          {topics.length > 0 && (
            <FilterSelect
              className="sm:hidden"
              label="Suivi"
              value={p.sujet ?? ""}
              options={[
                { value: "", label: "Aucun", href: href(p, { sujet: undefined, periode: undefined }) },
                ...topics.map((t) => ({ value: t.slug, label: t.name, href: href(p, { sujet: t.slug, periode: undefined }) })),
              ]}
            />
          )}
          <FilterSelect
            label="Tri"
            value={sort}
            options={(Object.keys(SORTS) as Sort[]).map((s) => ({ value: s, label: SORTS[s], href: href(p, { tri: s }) }))}
          />
          <FilterSelect
            label="Origine"
            value={origin}
            options={(Object.keys(ORIGINS) as Origin[]).map((o) => ({ value: o, label: ORIGINS[o], href: href(p, { origine: o === "tout" ? undefined : o }) }))}
          />
          <FilterSelect
            label="Période"
            value={period}
            options={(Object.keys(PERIODS) as Period[]).map((d) => ({ value: d, label: PERIOD_LABELS[d], href: href(p, { periode: d }) }))}
          />
          {prevIso && <FilCheckbox checked={hideSeen} href={href(p, { vus: hideSeen ? undefined : "non" })} label="Depuis ma dernière visite" />}
          <FilLink href={href(p, { masquer: hideDisliked ? "non" : undefined })} className="inline-flex min-h-9 items-center text-subtle underline decoration-line-strong underline-offset-4 hover:text-fg">
            {hideDisliked ? "Afficher les sujets écartés" : "Masquer les sujets écartés"}
          </FilLink>
        </div>
      </header>

      <FilResults>
        {error && (
          <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
            <IconError size={18} className="text-rose-300" />
            Le fil n&apos;a pas pu être chargé.{" "}
            <Link href={href(p, { page: page > 1 ? String(page) : undefined })} className="font-semibold underline underline-offset-4">
              Réessayer
            </Link>
          </div>
        )}
        {list.length === 0 && !error && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            <IconEmpty size={24} className="text-subtle" />
            <p className="m-0">
              {hideSeen ? `Aucun nouveau sujet depuis ta dernière visite ${scope}.` : `Aucun sujet ${scope}.`}
            </p>
            {exits.length > 0 && (
              <p className="m-0 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
                {exits.map((x) => (
                  <FilLink key={x.label} href={x.href} className={link}>{x.label}</FilLink>
                ))}
              </p>
            )}
          </div>
        )}
        <div>
          {list.map((c) => (
            <NewsCard
              key={c.id}
              c={c}
              categoryName={c.category ? catName.get(c.category) : undefined}
              isNew={prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit}
              topics={tMap}
            />
          ))}
        </div>

        {(page > 1 || hasNext) && (
          <nav className="mt-6 flex justify-between text-sm" aria-label="Pages">
            {page > 1 ? <FilLink href={href(p, { page: String(page - 1) })} className="inline-flex min-h-10 items-center gap-2 text-muted hover:text-fg"><IconPrev />Précédentes</FilLink> : <span />}
            {hasNext && <FilLink href={href(p, { page: String(page + 1) })} className="inline-flex min-h-10 items-center gap-2 text-muted hover:text-fg">Suite<IconNext /></FilLink>}
          </nav>
        )}
        {!hasNext && list.length > 0 && (
          <div className="mt-6 flex flex-col items-center gap-2 text-center text-sm text-subtle">
            <p className="m-0">
              {hideSeen ? `Tu as vu tous les nouveaux sujets ${scope}.` : `Fin du fil ${scope}.`}
            </p>
            <Link href={topic ? `/archives?sujet=${encodeURIComponent(topic.slug)}` : "/archives"} className={link}>
              Plus ancien : voir les archives
            </Link>
            {exits.length > 0 && (
              <p className="m-0 flex flex-wrap justify-center gap-x-5 gap-y-2">
                {exits.map((x) => (
                  <FilLink key={x.label} href={x.href} className={link}>{x.label}</FilLink>
                ))}
              </p>
            )}
          </div>
        )}
      </FilResults>
    </div>
    </FilTransition>
  );
}
