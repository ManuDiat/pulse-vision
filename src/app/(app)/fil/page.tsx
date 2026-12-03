import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { FilterSelect } from "@/components/FilterSelect";
import { IconChevron, IconClock, IconEmpty, IconError, IconFollow, IconHot, IconNext, IconPrev } from "@/components/Icons";
import { getCategories } from "@/lib/shared-reads";
import { getTopics, topicMap } from "@/lib/topics";
import { TopicViews } from "@/components/TopicViews";
import { getSeries } from "@/lib/trends";
import { Sparkline } from "@/components/Trends";
import { FilCheckbox, FilLink, FilResults, FilTransition } from "@/components/FilTransition";
import { TierTitle } from "@/components/Magnitude";
import { serverChrono } from "@/lib/server-chrono";
import { rankedWindow } from "@/lib/ranked-window";
import { LIGHT_SELECT, buildTiers, fetchPaged, forMeScore, loadFull, rankRows, type LightRow, type Tiers } from "@/lib/tiers";
import { loadPending, type Pending } from "@/lib/pending";
import { PendingBlock } from "@/components/PendingBlock";
import { WEIGHT_MIN } from "@/lib/priority";
import { BriefList, TierCard, UneCard, type CardCtx } from "@/components/TierCards";
import { Peremption } from "@/components/Peremption";
import { TriFil } from "@/components/TriFil";

export const dynamic = "force-dynamic";

const SORTS = {
  importance: "Importantes",
  nouveautes: "Nouveautés",
  recent: "Récent",
  pourmoi: "Pour moi",
  ancien: "Pour moi (ancien calcul)",
  pertinence: "Pertinence",
  popularite: "Popularité",
  vues: "Vues",
} as const;
/** Tri par vues : seulement côté Tweets. L'ancien calcul de pertinence reste visible jusqu'au 1er décembre inclus, pour comparer. */
const OLD_CALC_UNTIL = Date.parse("2026-12-02T00:00:00+04:00");
const newsSorts = (): Sort[] => ["importance", "nouveautes", "recent", "pourmoi", ...(Date.now() < OLD_CALC_UNTIL ? (["ancien"] as const) : []), "pertinence", "popularite"];
/** Les deux façons de lire les News, choisies d'un clic : les plus importantes, ou les nouveautés qui ont du poids */
const MODES = ["importance", "nouveautes"] as const;
const PERIOD_LABELS: Record<Period, string> = {
  "1h": "Dernière heure",
  "4h": "4 dernières heures",
  "6h": "6 dernières heures",
  "12h": "12 dernières heures",
  "24h": "24 heures",
  "72h": "72 heures",
  "7j": "7 jours",
};
// Fenêtre en heures, sur la première apparition du sujet (publication, sinon repérage) :
// une vieille news reprise récemment n'est pas une news fraîche.
const PERIODS = { "1h": 1, "4h": 4, "6h": 6, "12h": 12, "24h": 24, "72h": 72, "7j": 168 } as const;
const DEFAULT_PERIOD: Period = "6h";
const PAGE_SIZE = 40;
type Sort = keyof typeof SORTS;
type Period = keyof typeof PERIODS;
type Params = { sujet?: string; cat?: string; tri?: string; periode?: string; masquer?: string; vus?: string; vue?: string; nature?: string; origine?: string; page?: string };
/**
 * Deux onglets : News (au moins un article de presse, les posts X qui en parlent y sont rangés)
 * et Tweets (posts X restés seuls). Un post X compte toujours dans la popularité de sa news.
 */
type Tab = "news" | "tweets";
/** Nature d'un post seul, côté Tweets : faits nouveaux, ou avis et astuces */
const NATURES = { tout: { label: "Toutes", kinds: null }, faits: { label: "Annonces et outils", kinds: ["annonce", "outil", "depot", "etude"] }, avis: { label: "Opinions et astuces", kinds: ["opinion", "tutoriel", "autre"] } } as const;
type Nature = keyof typeof NATURES;
/**
 * Signaux X : un post seul qui annonce quelque chose d'important avant tout article. Affichés en tête
 * des News pendant 12 h au plus, 3 au maximum ; ils quittent le bandeau dès qu'un article les rejoint.
 */
const SIGNAL_HOURS = 12;
const SIGNAL_MAX = 3;
const SIGNAL_MIN_RELEVANCE = 50;
const SIGNAL_MIN_VIEWS = 50_000;
const SIGNAL_MIN_RELIABILITY = 4;

/**
 * Tri « Importance » (News) : le fil se range en étages. À la une : les news majeures (4 au plus) ;
 * Pour toi : peu reprises mais dans les goûts d'Emmanuel (pertinence élevée, « Intéressant » ou sujet suivi) ;
 * Notables ; puis En bref, une ligne par news, les plus récentes d'abord.
 */
// Pour toi : pertinence ≥ 58, soit au moins « dans ses thèmes » et « un fait nouveau clair » (fit 2, value 2)
const TIER_LIMITS = { une: 4, pourToi: 6, pourToiMinRelevance: 58, notables: 20, brief: 60 };
const BRIEF_SHOWN = 12;

const pick = <T extends object>(obj: T, key: string | undefined, fallback: keyof T): keyof T =>
  key !== undefined && Object.hasOwn(obj, key) ? (key as keyof T) : fallback;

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
  const chrono = serverChrono("/fil");
  const sortAsked = pick(SORTS, p.tri, p.vue === "tweets" || p.origine === "x" ? "recent" : "importance") as Sort;
  const topics = await getTopics();
  const topic = p.sujet ? topics.find((t) => t.slug === p.sujet) ?? null : null;
  // Une page de sujet suivi montre tout ce qui le concerne : 72 h par défaut
  const period = pick(PERIODS, p.periode, topic ? "72h" : DEFAULT_PERIOD) as Period;
  const hideDisliked = p.masquer !== "non";
  // Ancien lien « Pépites X » (?origine=x) : onglet Tweets
  const tab: Tab = p.vue === "tweets" || p.origine === "x" ? "tweets" : "news";
  const nature = (tab === "tweets" ? pick(NATURES, p.nature, "tout") : "tout") as Nature;
  const isTweets = p.vue === "tweets" || p.origine === "x";
  const newsOnly = sortAsked === "importance" || sortAsked === "nouveautes";
  const sort: Sort = (sortAsked === "vues" && !isTweets) || (newsOnly && isTweets) || (sortAsked === "ancien" && Date.now() >= OLD_CALC_UNTIL) ? "recent" : sortAsked;
  const page = Math.max(1, Math.min(50, Number.parseInt(p.page ?? "1", 10) || 1));
  const supabase = db();
  // Bloc « Vues utiles » : nombre de news du sujet sur 7 jours (même base que les vues), lancé en parallèle du fil
  const topicWeekP = topic
    ? supabase
        .from("clusters")
        .select("id, ft:cluster_topics!inner(topic_id)", { count: "exact", head: true })
        .eq("ft.topic_id", topic.id)
        .gte("first_at", new Date(Date.now() - 168 * 3600_000).toISOString())
        .gt("source_count", 0)
        .eq("x_only", false)
        .not("scored_at", "is", null)
        .or("kind.is.null,kind.neq.depot")
        .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
        .then((r) => r)
    : null;
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const prevIso = prevVisit ? new Date(prevVisit).toISOString() : null;
  const hideSeen = p.vus === "non" && prevIso !== null;

  const since = new Date(Date.now() - PERIODS[period] * 3600_000).toISOString();
  // Filtres communs à toutes les requêtes du fil
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filtered = <Q extends { gte: any; gt: any; eq: any; or: any; in: any }>(q: Q, forTab: Tab = tab, forCount = false): Q => {
    let r = q.gte("first_at", since).gt("source_count", 0);
    if (p.sujet) r = r.eq("ft.topic_id", topic?.id ?? -1);
    if (p.cat) r = r.eq("category", p.cat);
    r = r.eq("x_only", forTab === "tweets");
    const kinds = forTab === "tweets" && !forCount ? NATURES[nature].kinds : null;
    if (kinds) r = r.in("kind", kinds);
    if (hideDisliked) r = r.or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (hideSeen) r = r.gt("first_seen_at", prevIso);
    return r;
  };
  const topicJoin = p.sujet ? ", ft:cluster_topics!inner(topic_id)" : "";
  /** Nombre de sujets d'un onglet, avec les filtres communs aux deux onglets (thème, période…), sans la nature */
  const countTab = async (t: Tab) => {
    const { count } = await filtered(supabase.from("clusters").select(`id${topicJoin}`, { count: "exact", head: true }), t, true);
    return count ?? null;
  };
  /** Signaux X du bandeau : seulement en tête de la première page des News */
  const loadSignals = async (): Promise<Cluster[]> => {
    if (tab !== "news" || page > 1) return [];
    // Colonnes légères d'abord (vues, fiabilité des comptes) pour choisir les SIGNAL_MAX, puis lecture complète de ceux-là seulement
    let q = supabase
      .from("clusters")
      .select(`id, x_views, articles(mentions(sources(reliability)))${topicJoin}`)
      .eq("x_only", true)
      .eq("kind", "annonce")
      .gte("relevance", SIGNAL_MIN_RELEVANCE)
      .gte("first_at", new Date(Date.now() - SIGNAL_HOURS * 3600_000).toISOString())
      .is("ai_hidden", null)
      .or("verdict.is.null,verdict.eq.1");
    if (p.sujet) q = q.eq("ft.topic_id", topic?.id ?? -1);
    if (p.cat) q = q.eq("category", p.cat);
    if (hideSeen) q = q.gt("first_seen_at", prevIso);
    const { data } = await q.order("relevance", { ascending: false }).order("x_views", { ascending: false }).limit(100);
    type SignalLight = { id: number; x_views: number | null; articles: { mentions: { sources: { reliability: number | null } | null }[] }[] };
    // Compte officiel ou fiable, ou post très vu
    const ids = ((data ?? []) as unknown as SignalLight[])
      .filter((c) => (c.x_views ?? 0) >= SIGNAL_MIN_VIEWS || c.articles.some((a) => a.mentions.some((m) => (m.sources?.reliability ?? 0) >= SIGNAL_MIN_RELIABILITY)))
      .slice(0, SIGNAL_MAX)
      .map((c) => c.id);
    if (!ids.length) return [];
    const { byId } = await loadFull(supabase, ids);
    return ids.map((id) => byId.get(id)).filter((c): c is Cluster => !!c);
  };

  // Nouveautés : combien de news en tout, et combien ont du poids (pour le lien « tout voir »)
  let lightCount = 0;
  let shownWeighty = 0;
  const loadClusters = async (): Promise<{ rows: Cluster[]; error: { message: string } | null }> => {
    if (sort === "pourmoi" || sort === "ancien" || sort === "nouveautes") {
      // Tri calculé : on classe d'abord des lignes légères, puis on charge la page demandée
      let ranked: { id: number; score: number }[];
      if (sort === "nouveautes") {
        // Les plus récentes d'abord, seulement celles qui ont du poids (pour le monde ou pour Emmanuel)
        const { data, error } = await fetchPaged<LightRow>((from, to) =>
          filtered(supabase.from("clusters").select(`${LIGHT_SELECT}${topicJoin}` as typeof LIGHT_SELECT))
            .order("first_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        );
        if (error) return { rows: [], error };
        const r = await rankRows(supabase, data, PERIODS[period]);
        if (r.error) return { rows: [], error: r.error };
        // Une news pas encore notée et peu reprise n'a encore aucun signal : elle attend sa note
        ranked = r.rows.filter((c) => (c.relevance != null || c.editors >= 3) && c.heft >= WEIGHT_MIN).map((c, i) => ({ id: c.id, score: -i }));
        lightCount = r.rows.length;
      } else {
        const { data, error } = await fetchPaged<{ id: number; relevance: number | null; relevance_v1: number | null; popularity: number; first_at: string }>((from, to) =>
          filtered(supabase.from("clusters").select(`id, relevance, relevance_v1, popularity, first_at${topicJoin}` as "id, relevance, relevance_v1, popularity, first_at"))
            .order("first_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        );
        if (error) return { rows: [], error };
        ranked = data
          .map((c) => ({ id: c.id as number, score: forMeScore(sort === "ancien" ? { ...c, relevance: c.relevance_v1 } : c) }))
          .sort((x, y) => y.score - x.score || y.id - x.id);
      }
      shownWeighty = ranked.length;
      const ids = ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE + 1).map((c) => c.id);
      if (!ids.length) return { rows: [], error: null };
      const full = await loadFull(supabase, ids);
      if (full.error) return { rows: [], error: full.error };
      const byId = full.byId;
      return { rows: ids.map((id) => byId.get(id)).filter((c): c is Cluster => !!c), error: null };
    }
    let q = filtered(supabase.from("clusters").select(p.sujet ? `${CLUSTER_SELECT}, ft:cluster_topics!inner(topic_id)` : CLUSTER_SELECT)).range(
      (page - 1) * PAGE_SIZE,
      page * PAGE_SIZE, // un de plus pour savoir s'il y a une page suivante
    );
    if (sort === "pertinence")
      q = q.order("relevance", { ascending: false, nullsFirst: false }).order("popularity", { ascending: false });
    else if (sort === "popularite") q = q.order("popularity", { ascending: false });
    else if (sort === "vues") q = q.order("x_views", { ascending: false });
    else q = q.order("first_at", { ascending: false });
    const { data, error } = await q.order("id", { ascending: false });
    return { rows: (data ?? []) as unknown as Cluster[], error };
  };

  // Importantes : une news pas encore notée n'a ni note, ni traduction, ni regroupement avec l'affaire qu'elle
  // suit (souvent un sujet déjà vu) ; elle attend le prochain tri, et on dit combien attendent
  let pending: Pending | null = null;
  const loadTiers = async (): Promise<{ tiers: Tiers | null; error: { message: string } | null }> => {
    if (sort !== "importance") return { tiers: null, error: null };
    // Période gardée en mémoire 2 minutes (jusqu'à 24 h, onglet News), avis relus maintenant ; sinon lecture directe comme avant
    const win =
      tab === "news" && (!p.sujet || topic)
        ? await rankedWindow({ hours: PERIODS[period], category: p.cat ?? null, topicId: topic?.id ?? null, hideDisliked })
        : null;
    if (win) {
      const rows = hideSeen ? win.rows.filter((c) => c.first_seen_at > prevIso!) : win.rows;
      const scored = rows.filter((c) => c.scored_at);
      const [tiersRes, waiting] = await Promise.all([buildTiers(supabase, win.rank(scored), TIER_LIMITS), loadPending(supabase, rows)]);
      pending = waiting;
      return tiersRes;
    }
    const { data, error } = await fetchPaged<LightRow & { scored_at: string | null; kind: string | null }>((from, to) =>
      filtered(supabase.from("clusters").select(`${LIGHT_SELECT}, scored_at, kind${topicJoin}` as typeof LIGHT_SELECT))
        .order("first_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    );
    if (error) return { tiers: null, error };
    const scored = data.filter((c) => c.scored_at);
    // Les news en attente sont chargées pendant le classement des notées (version brute, sans appel IA)
    const [ranked, waiting] = await Promise.all([rankRows(supabase, scored, PERIODS[period]), loadPending(supabase, data)]);
    pending = waiting;
    if (ranked.error) return { tiers: null, error: ranked.error };
    return buildTiers(supabase, ranked.rows, TIER_LIMITS);
  };

  // Courbe par semaine sur une page de sujet, ou à défaut de thème
  const trend = topic ? (["topic", String(topic.id)] as const) : p.cat ? (["category", p.cat] as const) : null;
  const [{ rows, error: listError }, { tiers, error: tiersError }, { data: categories }, status, series, signals, newsCount, tweetsCount] = await Promise.all([
    chrono.time("liste", sort === "importance" ? Promise.resolve({ rows: [] as Cluster[], error: null }) : loadClusters()),
    chrono.time("etages", loadTiers()),
    getCategories(),
    chrono.time("statut", getCollectStatus()),
    trend ? getSeries(trend[0], trend[1]) : Promise.resolve(null),
    chrono.time("signaux", loadSignals()),
    chrono.time("compte_news", countTab("news")),
    chrono.time("compte_tweets", countTab("tweets")),
  ]);
  chrono.done();

  const error = listError ?? tiersError;
  // Lu après coup : TypeScript ne suit pas l'affectation faite dans loadTiers
  const waiting = pending as Pending | null;
  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const hasNext = rows.length > PAGE_SIZE;
  const list = tiers ? [...tiers.une, ...tiers.pourToi, ...tiers.notables, ...tiers.brief] : rows.slice(0, PAGE_SIZE);
  const catLabel = p.cat ? catName.get(p.cat) : null;
  const tMap = topicMap(topics);
  const topicWeek = topicWeekP ? (await topicWeekP).count ?? null : null;
  const isNew = (c: Cluster) => prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit;
  const ctx: CardCtx = { cats: catName, topics: tMap, isNew };
  const chip = (active: boolean) =>
    `flex min-h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm transition ${
      active ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line text-muted hover:border-line-strong hover:text-fg"
    }`;

  const periodKeys = Object.keys(PERIODS) as Period[];
  const wider = periodKeys[periodKeys.indexOf(period) + 1] ?? null;
  const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
  // Message de fin ou d'absence : dire quels filtres limitent la liste, et comment les lever
  const exits = [
    hideSeen && { label: "Afficher tous les sujets", href: href(p, { vus: undefined }) },
    wider && { label: `Élargir à ${PERIOD_LABELS[wider as Period].toLowerCase()}`, href: href(p, { periode: wider }) },
    p.cat && { label: "Tous les thèmes", href: href(p, { cat: undefined }) },
    nature !== "tout" && { label: "Toutes les natures", href: href(p, { nature: undefined }) },
    p.sujet && { label: "Quitter le sujet", href: href(p, { sujet: undefined, periode: undefined }) },
  ].filter(Boolean) as { label: string; href: string }[];
  const scope = `${tab === "tweets" ? "parmi les tweets, " : ""}${topic ? `sur ${topic.name}, ` : ""}${catLabel ? `en ${catLabel}, ` : ""}sur ${period === "1h" ? "la dernière heure" : period === "7j" ? "les 7 derniers jours" : `les ${PERIODS[period]} dernières heures`}`;

  return (
    <FilTransition>
    <Peremption mode={topic ? "off" : "hide"} className="mx-auto flex max-w-3xl flex-col gap-6">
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
        {topic && <TopicViews topic={topic} count={topicWeek} />}
        {!topic && <TriFil />}
        <nav aria-label="News ou tweets" className="inline-flex w-fit gap-0.5 rounded-full border border-line-strong p-1">
          {(["news", "tweets"] as const).map((t) => {
            const on = tab === t;
            const n = t === "news" ? newsCount : tweetsCount;
            return (
              <FilLink
                key={t}
                href={href(p, { vue: t === "tweets" ? "tweets" : undefined, origine: undefined, nature: undefined, tri: t === "news" && p.tri === "vues" ? undefined : p.tri })}
                className={`flex min-h-9 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm transition ${on ? "bg-accent-soft font-semibold text-accent-fg" : "text-muted hover:text-fg"}`}
                aria-current={on ? "page" : undefined}
              >
                {t === "news" ? "News" : "Tweets"}
                {n !== null && <span className={`text-xs tabular-nums ${on ? "text-accent-fg/80" : "text-subtle"}`}>{n}</span>}
              </FilLink>
            );
          })}
        </nav>
        {tab === "news" && (
          <nav aria-label="Importantes ou nouveautés" className="flex flex-col gap-1.5">
            <div className="inline-flex w-fit gap-0.5 rounded-full border border-line-strong p-1">
              {MODES.map((m) => {
                const on = sort === m;
                return (
                  <FilLink
                    key={m}
                    href={href(p, { tri: m === "importance" ? undefined : m })}
                    className={`flex min-h-9 items-center whitespace-nowrap rounded-full px-4 text-sm transition ${on ? "bg-accent-soft font-semibold text-accent-fg" : "text-muted hover:text-fg"}`}
                    aria-current={on ? "page" : undefined}
                  >
                    {SORTS[m]}
                  </FilLink>
                );
              })}
            </div>
            <p className="m-0 text-[13px] text-subtle">
              {sort === "nouveautes"
                ? "Les plus récentes d'abord, seulement celles qui comptent pour le monde de l'IA ou pour toi."
                : sort === "importance"
                  ? "Ce qui compte le plus sur la période, pour le monde de l'IA ou pour toi. Les autres épisodes d'une affaire sont repliés dessous."
                  : `Tri ${SORTS[sort].toLowerCase()}.`}
            </p>
          </nav>
        )}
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
            options={(tab === "tweets" ? (Object.keys(SORTS) as Sort[]) : newsSorts()).map((s) => ({ value: s, label: SORTS[s], href: href(p, { tri: s }) }))}
          />
          {tab === "tweets" && (
            <FilterSelect
              label="Nature"
              value={nature}
              options={(Object.keys(NATURES) as Nature[]).map((n) => ({ value: n, label: NATURES[n].label, href: href(p, { nature: n === "tout" ? undefined : n }) }))}
            />
          )}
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
        {signals.length > 0 && (
          <section aria-label="Signaux X" className="mb-2 rounded-xl border border-accent/40 bg-accent-soft/40 px-4 pt-3 sm:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-fg">
                <IconHot size={15} />
                Signaux X, pas encore d&apos;article
              </h2>
              <p className="m-0 text-[13px] text-subtle">Annonces repérées sur X ces {SIGNAL_HOURS} dernières heures. Elles quittent le bandeau dès qu&apos;elles sont rattachées à un article.</p>
            </div>
            <div className="[&>article:last-child]:border-b-0">
              {signals.map((c) => (
                <NewsCard
                  key={c.id}
                  c={c}
                  categoryName={c.category ? catName.get(c.category) : undefined}
                  isNew={prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit}
                  topics={tMap}
                />
              ))}
            </div>
          </section>
        )}
        {tiers && waiting && waiting.total > 0 && list.length > 0 && (
          <p className="m-0 mb-2 text-sm text-subtle">
            <IconClock size={14} className="mr-1.5 inline align-[-2px]" />
            {waiting.total === 1 ? "1 news arrivée attend" : `${waiting.total} news arrivées attendent`} le prochain tri, à {formatTime(new Date(waiting.next))} : note, traduction et regroupement avec les sujets déjà vus.{" "}
            <a href="#en-attente" className={link}>Les voir en bas</a>
          </p>
        )}
        {tiers && waiting && list.length === 0 && <PendingBlock p={waiting} ctx={ctx} moreHref={href(p, { tri: "recent" })} className="mb-6" />}
        {list.length === 0 && !error && !(tiers && waiting && waiting.total > 0) && (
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
        {tiers ? (
          <div>
            {tiers.une.length > 0 && (
              <section aria-label="À la une" className="mt-10 first:mt-2">
                <TierTitle note={`les plus importantes, ${scope.replace(/^sur /, "")}`}>À la une</TierTitle>
                {tiers.une.map((c) => (
                  <UneCard key={c.id} c={c} ctx={ctx} suites={tiers.suites.get(c.id)} />
                ))}
              </section>
            )}
            {tiers.pourToi.length > 0 && (
              <section aria-label="Pour toi" className="mt-10 first:mt-2">
                <TierTitle note="dans tes goûts, tes « Plus comme ça » ou tes suivis">Pour toi</TierTitle>
                {tiers.pourToi.map((c) => (
                  <TierCard key={c.id} c={c} ctx={ctx} m={tiers.mag.get(c.id) ?? "mineure"} suites={tiers.suites.get(c.id)} />
                ))}
              </section>
            )}
            {tiers.notables.length > 0 && (
              <section aria-label="Notables" className="mt-10 first:mt-2">
                <TierTitle>Notables</TierTitle>
                {tiers.notables.map((c) => (
                  <TierCard key={c.id} c={c} ctx={ctx} suites={tiers.suites.get(c.id)} />
                ))}
              </section>
            )}
            {tiers.brief.length > 0 && (
              <section aria-label="En bref" className="mt-10 first:mt-2">
                <TierTitle note={`${tiers.briefTotal} autres news, les plus récentes d'abord ; clique pour déplier`}>En bref</TierTitle>
                <BriefList items={tiers.brief.slice(0, BRIEF_SHOWN)} ctx={ctx} />
                {tiers.brief.length > BRIEF_SHOWN && (
                  <details className="group mt-2">
                    <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm text-accent-fg hover:text-accent">
                      <IconChevron size={15} className="transition group-open:rotate-180" />
                      <span className="group-open:hidden">Voir les {tiers.brief.length - BRIEF_SHOWN} suivantes</span>
                      <span className="hidden group-open:inline">Replier</span>
                    </summary>
                    <BriefList items={tiers.brief.slice(BRIEF_SHOWN)} ctx={ctx} className="mt-2" />
                  </details>
                )}
                {tiers.briefTotal > tiers.brief.length && (
                  <p className="mt-3 text-sm text-subtle">
                    Les {tiers.briefTotal - tiers.brief.length} plus anciennes sont dans le{" "}
                    <FilLink href={href(p, { tri: "recent" })} className={link}>tri Récent</FilLink>.
                  </p>
                )}
              </section>
            )}
            {waiting && list.length > 0 && <PendingBlock p={waiting} ctx={ctx} moreHref={href(p, { tri: "recent" })} className="mt-10" />}
          </div>
        ) : (
          <div>
            {list.map((c) => (
              <NewsCard key={c.id} c={c} categoryName={c.category ? catName.get(c.category) : undefined} isNew={isNew(c)} topics={tMap} />
            ))}
          </div>
        )}

        {sort === "nouveautes" && !hasNext && lightCount > shownWeighty && (
          <p className="mt-4 text-sm text-subtle">
            {lightCount - shownWeighty} autres news plus légères sur la période.{" "}
            <FilLink href={href(p, { tri: "recent" })} className={link}>Tout voir</FilLink>
          </p>
        )}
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
    </Peremption>
    </FilTransition>
  );
}
