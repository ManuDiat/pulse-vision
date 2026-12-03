import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, type Cluster } from "@/components/NewsCard";
import { getTopics, topicMap } from "@/lib/topics";
import { getCategories } from "@/lib/shared-reads";
import { IconChevron, IconEmpty, IconError } from "@/components/Icons";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { formatWeek, getTrends } from "@/lib/trends";
import { getBrief, paragraphs } from "@/lib/briefs";
import { TrendsSection } from "@/components/Trends";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { BubbleLegend, BubbleMap, colorOf } from "@/components/BubbleMap";
import { toBubbles } from "@/lib/bubbles";
import { viewHref } from "@/lib/viewdata";
import { TierTitle } from "@/components/Magnitude";
import { BriefList, Card, TierCard, UneCard, type CardCtx } from "@/components/TierCards";
import { Peremption } from "@/components/Peremption";
import { serverChrono } from "@/lib/server-chrono";
import { loadPending } from "@/lib/pending";
import { PendingBlock } from "@/components/PendingBlock";
import { rankedWindow } from "@/lib/ranked-window";
import { LIGHT_SELECT, buildTiers, chunks, fetchPaged, rankRows, type LightRow, type Ranked } from "@/lib/tiers";

export const dynamic = "force-dynamic";

// Le Briefing est une édition finie d'une période (1 h à 7 jours) : la carte en ronds des affaires
// du moment, puis les étages d'importance (À la une, Pour toi, Notables, En bref), les pépites X,
// le bilan et les tendances. Rien n'est généré ici : tout vient de la notation.
// Règle : une news entre dans le Briefing si elle est apparue (publiée, ou repérée quand la source
// ne donne pas de date) dans la période. Une reprise récente d'une vieille news ne suffit pas.
const PERIODS = { "1h": ["1 h", 1], "4h": ["4 h", 4], "6h": ["6 h", 6], "12h": ["12 h", 12], "24h": ["24 h", 24], "7j": ["7 jours", 168] } as const;
type Period = keyof typeof PERIODS;
const DEFAULT_PERIOD: Period = "24h";
// Pour toi : pertinence ≥ 58, soit au moins « dans ses thèmes » et « un fait nouveau clair » (fit 2, value 2)
const TIER_LIMITS = { une: 4, pourToi: 5, pourToiMinRelevance: 58, notables: 8, brief: 40 };
const BRIEF_SHOWN = 10;
/** Ronds de la carte : plus sur une semaine */
const BUBBLES_MAX = { short: 9, week: 12 };
/** Pépites X : posts X sans article de presse, choisis d'abord selon tes goûts */
const GEMS_COUNT = 5;

type Params = { periode?: string | string[]; theme?: string | string[] };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function Briefing({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const chrono = serverChrono("/");
  const asked = one(p.periode);
  const period: Period = asked && Object.hasOwn(PERIODS, asked) ? (asked as Period) : DEFAULT_PERIOD;
  const [periodLabel, hours] = PERIODS[period];
  const supabase = db();
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const since = new Date(Date.now() - hours * 3600_000).toISOString();

  const { data: categories } = await getCategories();
  const cats = (categories ?? []) as { slug: string; name: string }[];
  const theme = cats.find((c) => c.slug === one(p.theme)) ?? null;
  const catName = new Map(cats.map((c) => [c.slug, c.name]));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inWindow = <Q extends { gte: any; gt: any; eq: any; or: any }>(q: Q): Q => {
    let r = q.gte("first_at", since).gt("source_count", 0);
    // Avis « Pas pour moi » et news masquées par l'IA (promo, spam, vide) écartés, sauf « Intéressant »
    r = r.or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (theme) r = r.eq("category", theme.slug);
    return r;
  };

  const loadMain = async () => {
    // Période gardée en mémoire 2 minutes (jusqu'à 24 h), avis relus maintenant ; sinon lecture directe comme avant
    const win = await chrono.time("p_memoire", rankedWindow({ hours, category: theme?.slug ?? null }));
    const { data: light, error } = win
      ? { data: win.rows, error: null }
      : await chrono.time("p_lecture", fetchPaged<LightRow & { kind: string | null; scored_at: string | null }>((from, to) =>
          inWindow(supabase.from("clusters").select(`${LIGHT_SELECT}, kind, scored_at, ${TITLE_EXTRA}`))
            .eq("x_only", false)
            .order("first_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ));
    if (error) return { error, rows: [] as Ranked[], pending: 0, total: 0, light: [], names: new Map<number, string>() };
    // Les dépôts de code bruts restent dans le fil ; les news pas encore notées attendent leur résumé
    const usable = light.filter((c) => c.scored_at && c.kind !== "depot");
    const dossierIds = [...new Set(usable.map((c) => c.dossier_id).filter((d): d is number => d != null))];
    const names = new Map<number, string>();
    // Noms des dossiers lus en même temps que le classement (rien ne les relie)
    const [ranked] = await Promise.all([
      chrono.time("p_classement", win ? Promise.resolve({ rows: win.rank(usable), error: null }) : rankRows(supabase, usable, hours)),
      chrono.time(
        "p_dossiers",
        Promise.all(
          chunks(dossierIds).map(async (part) => {
            // Un nom manquant n'empêche pas de grouper : on prend alors le titre de l'épisode principal
            const { data: ds } = await supabase.from("dossiers").select("id, title_fr").in("id", part);
            for (const d of (ds ?? []) as { id: number; title_fr: string }[]) names.set(d.id, d.title_fr);
          }),
        ),
      ),
    ]);
    if (ranked.error) return { error: ranked.error, rows: [] as Ranked[], pending: 0, total: 0, light, names: new Map<number, string>() };
    return { error: null, rows: ranked.rows, pending: light.filter((c) => !c.scored_at).length, total: light.length, light, names };
  };

  const [main, gemsRes, status, topicList, trends, brief] = await Promise.all([
    chrono.time("principal", loadMain()),
    inWindow(supabase.from("clusters").select(CLUSTER_SELECT))
      .eq("x_only", true)
      .not("scored_at", "is", null)
      .order("relevance", { ascending: false, nullsFirst: false })
      .order("popularity", { ascending: false })
      .limit(GEMS_COUNT),
    chrono.time("statut", getCollectStatus()),
    getTopics(),
    chrono.time("tendances", getTrends()),
    getBrief(),
  ]);
  chrono.step("lectures");
  // Étages des news notées, et en même temps les news en attente de tri (version brute, sans appel IA)
  const [tiersRes, pending] = await Promise.all([
    main.error ? { tiers: null, error: main.error } : buildTiers(supabase, main.rows, TIER_LIMITS),
    chrono.time("en_attente", loadPending(supabase, main.light)),
  ]);
  chrono.step("etages");
  const tiers = tiersRes.tiers;
  const error = main.error ?? tiersRes.error;
  const shown = new Set(tiers ? [...tiers.une, ...tiers.pourToi, ...tiers.notables, ...tiers.brief].map((c) => c.id) : []);
  await withShown(main.rows as (Ranked & TitleFields)[]);
  chrono.done();
  const bubbles = toBubbles(main.rows, main.names, shown, period === "7j" ? BUBBLES_MAX.week : BUBBLES_MAX.short, undefined, (id) =>
    viewHref({ periode: period, theme: theme?.slug }, "loupe", { news: id }),
  );
  const tMap = topicMap(topicList);
  const topicSlugs = new Map(topicList.map((t) => [String(t.id), t.slug]));
  const gems = (gemsRes.data ?? []) as unknown as Cluster[];

  const isNew = (c: Cluster) => prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit;
  const ctx: CardCtx = { cats: catName, topics: tMap, isNew };
  const [lead, ...une] = tiers?.une ?? [];
  const shownCount = main.rows.length;
  const newCount = prevVisit === null ? null : main.rows.filter((c) => new Date(c.first_at).getTime() > prevVisit).length;

  const href = (change: { periode?: string; theme?: string }) => {
    const next = { periode: period === DEFAULT_PERIOD ? undefined : period, theme: theme?.slug, ...change };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return qs ? `/?${qs}` : "/";
  };
  const filPeriod = hours <= 1 ? "1h" : hours <= 6 ? "6h" : hours <= 24 ? "24h" : "72h";
  const filHref = `/fil?periode=${filPeriod}${theme ? `&cat=${encodeURIComponent(theme.slug)}` : ""}`;

  const today = new Date().toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" });
  const sectionTitle = "m-0 font-sans text-lg/7 font-semibold text-fg";
  const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
  const chip = (on: boolean) =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
      on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
    }`;
  const scopeLabel = period === "7j" ? "sur 7 jours" : `sur ${periodLabel}`;
  const tocItem = "flex min-h-9 items-center justify-between gap-3 rounded-md text-muted hover:text-fg";
  const sections = [
    bubbles.length > 0 && ["carte", "La carte", bubbles.length],
    lead && ["une", "À la une", 1 + une.length],
    tiers?.pourToi.length && ["pour-toi", "Pour toi", tiers.pourToi.length],
    tiers?.notables.length && ["notables", "Notables", tiers.notables.length],
    tiers?.brief.length && ["bref", "En bref", tiers.briefTotal],
    pending.total > 0 && ["en-attente", "En attente de tri", pending.total],
    gems.length > 0 && ["pepites", "Pépites X", gems.length],
    brief && !theme && ["bilan", "Bilan de la semaine", null],
    !theme && ["tendances", "Tendances de la semaine", null],
  ].filter(Boolean) as [string, string, number | null][];
  const toc = sections.map(([id, label, n]) => (
    <a key={id} href={`#${id}`} className={tocItem}>
      {label} {n != null && <span className="text-subtle">{n}</span>}
    </a>
  ));
  const anyNews = !!tiers && tiers.une.length + tiers.pourToi.length + tiers.notables.length + tiers.brief.length > 0;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row lg:gap-14">
      <Peremption mode="fade" className="flex min-w-0 max-w-3xl flex-1 flex-col gap-10">
        <CollectAlerts s={status} />

        <header className="flex flex-col gap-3">
          <p className="m-0 text-sm font-semibold uppercase tracking-widest text-accent">{today}</p>
          <h1 className="m-0 font-serif text-4xl/10 font-bold md:text-5xl/[52px]">Ton briefing</h1>
          <p className="m-0 text-base text-muted">
            {[
              `${shownCount} news ${scopeLabel}${theme ? ` en ${theme.name}` : ""}`,
              newCount !== null && newCount > 0 ? `${newCount} depuis ta dernière visite` : null,
              status.lastAt ? `collecte de ${formatTime(status.lastAt)}` : null,
              pending.total > 0 ? `${pending.total} en attente de tri, prochain tri à ${formatTime(new Date(pending.next))}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <nav aria-label="Période" className="flex flex-wrap gap-1.5">
            {(Object.keys(PERIODS) as Period[]).map((k) => (
              <Link key={k} href={href({ periode: k === DEFAULT_PERIOD ? undefined : k })} aria-current={period === k ? "page" : undefined} className={chip(period === k)}>
                {PERIODS[k][0]}
              </Link>
            ))}
          </nav>
          <nav aria-label="Thème" className="flex flex-wrap gap-1.5">
            <Link href={href({ theme: undefined })} aria-current={!theme ? "page" : undefined} className={chip(!theme)}>
              Tous les thèmes
            </Link>
            {cats.map((c) => (
              <Link key={c.slug} href={href({ theme: c.slug })} aria-current={theme?.slug === c.slug ? "page" : undefined} className={chip(theme?.slug === c.slug)}>
                <span className="inline-block size-2 rounded-full" style={{ background: colorOf(c.slug) }} aria-hidden="true" />
                {c.name}
              </Link>
            ))}
          </nav>
        </header>

        {error && (
          <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
            <IconError size={18} className="text-rose-300" />
            Le briefing n&apos;a pas pu être chargé. <Link href={href({})} className="font-semibold underline underline-offset-4">Réessayer</Link>
          </div>
        )}
        {!anyNews && !error && pending.total === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            <IconEmpty size={24} className="text-subtle" />
            <p className="m-0">Aucune news publiée {scopeLabel}{theme ? ` en ${theme.name}` : ""} pour l&apos;instant.</p>
            {period !== "7j" && (
              <Link href={href({ periode: period === "24h" ? "7j" : "24h" })} className={link}>
                Élargir à {period === "24h" ? "7 jours" : "24 h"}
              </Link>
            )}
          </div>
        )}

        {!anyNews && !error && <PendingBlock p={pending} ctx={ctx} moreHref={`${filHref}&tri=recent`} />}

        {anyNews && (
          <details className="group rounded-xl border border-line lg:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-muted [&::-webkit-details-marker]:hidden">
              Dans cette édition
              <span className="text-subtle group-open:hidden">Afficher</span>
              <span className="hidden text-subtle group-open:inline">Masquer</span>
            </summary>
            <nav aria-label="Dans cette édition" className="flex flex-col border-t border-line px-4 py-2 text-sm">{toc}</nav>
          </details>
        )}

        {bubbles.length > 0 && (
          <section id="carte" aria-labelledby="h-carte" className="flex scroll-mt-24 flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="h-carte" className={sectionTitle}>La carte {scopeLabel}</h2>
              <span className="text-sm text-subtle">un rond par affaire, toucher pour lire</span>
            </div>
            <div className="overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]">
              <div className="hidden sm:block">
                <BubbleMap bubbles={bubbles} width={720} height={440} label={`Carte des affaires ${scopeLabel}`} />
              </div>
              <div className="sm:hidden">
                <BubbleMap bubbles={bubbles.slice(0, 7)} width={400} height={520} label={`Carte des affaires ${scopeLabel}`} />
              </div>
            </div>
            <BubbleLegend categories={theme ? [theme] : cats} />
          </section>
        )}

        {lead && (
          <section id="une" aria-labelledby="h-une" className="flex scroll-mt-24 flex-col gap-4">
            <TierTitle note={`les plus importantes ${scopeLabel}`}>
              <span id="h-une">À la une</span>
            </TierTitle>
            <div className="flex flex-col">
              <UneCard c={lead} ctx={ctx} suites={tiers?.suites.get(lead.id)} lead />
              {une.map((c) => (
                <UneCard key={c.id} c={c} ctx={ctx} suites={tiers?.suites.get(c.id)} />
              ))}
            </div>
          </section>
        )}

        {tiers && tiers.pourToi.length > 0 && (
          <section id="pour-toi" aria-label="Pour toi" className="flex scroll-mt-24 flex-col">
            <TierTitle note="dans tes goûts, tes « Plus comme ça » ou tes suivis">Pour toi</TierTitle>
            {tiers.pourToi.map((c) => (
              <TierCard key={c.id} c={c} ctx={ctx} m={tiers.mag.get(c.id) ?? "mineure"} suites={tiers.suites.get(c.id)} />
            ))}
          </section>
        )}

        {tiers && tiers.notables.length > 0 && (
          <section id="notables" aria-label="Notables" className="flex scroll-mt-24 flex-col">
            <TierTitle>Notables</TierTitle>
            {tiers.notables.map((c) => (
              <TierCard key={c.id} c={c} ctx={ctx} suites={tiers.suites.get(c.id)} />
            ))}
          </section>
        )}

        {tiers && tiers.brief.length > 0 && (
          <section id="bref" aria-label="En bref" className="flex scroll-mt-24 flex-col">
            <TierTitle note={`${tiers.briefTotal} autres news, les plus récentes d'abord ; clique pour déplier`}>En bref</TierTitle>
            <BriefList items={tiers.brief.slice(0, BRIEF_SHOWN)} ctx={ctx} />
            {tiers.brief.length > BRIEF_SHOWN && (
              <details className="group mt-2">
                <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm text-accent-fg hover:text-accent [&::-webkit-details-marker]:hidden">
                  <IconChevron size={15} className="transition group-open:rotate-180" />
                  <span className="group-open:hidden">Voir les {tiers.brief.length - BRIEF_SHOWN} suivantes</span>
                  <span className="hidden group-open:inline">Replier</span>
                </summary>
                <BriefList items={tiers.brief.slice(BRIEF_SHOWN)} ctx={ctx} className="mt-2" />
              </details>
            )}
            {tiers.briefTotal > tiers.brief.length && (
              <Link href={filHref + "&tri=recent"} className={`mt-2 w-fit text-sm ${link}`}>
                Toutes les news dans le fil
              </Link>
            )}
          </section>
        )}

        {anyNews && <PendingBlock p={pending} ctx={ctx} moreHref={`${filHref}&tri=recent`} />}

        {gems.length > 0 && (
          <section id="pepites" aria-labelledby="h-gems" className="flex scroll-mt-24 flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="h-gems" className={sectionTitle}>Pépites X</h2>
              <Link href={`/fil?vue=tweets&periode=${filPeriod}&tri=pertinence`} className={`text-sm ${link}`}>
                Toutes les pépites
              </Link>
            </div>
            <p className="m-0 text-sm text-muted">Posts X sans article de presse : tips et infos de première main, choisis selon tes goûts.</p>
            <div>
              {gems.map((c) => (
                <Card key={c.id} c={c} ctx={ctx} />
              ))}
            </div>
          </section>
        )}

        {anyNews && brief && !theme && (
          <section id="bilan" aria-labelledby="h-bilan" className="flex scroll-mt-24 flex-col gap-3">
            <h2 id="h-bilan" className={sectionTitle}>Bilan de la semaine</h2>
            <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-6">
              <p className="m-0 text-sm font-semibold uppercase tracking-widest text-accent">Semaine du {formatWeek(brief.week_start)}</p>
              <h3 className="m-0 font-serif text-2xl/8 font-bold">{brief.title}</h3>
              <p className="m-0 font-serif text-base/7 text-body">{paragraphs(brief.summary)[0]}</p>
              <Link href={`/bilans?semaine=${brief.week_start}`} className={`w-fit text-sm ${link}`}>
                Lire le bilan complet{brief.highlights.length ? ` et ses ${brief.highlights.length} temps forts` : ""}
              </Link>
            </div>
          </section>
        )}

        {anyNews && !theme && <TrendsSection t={trends} topicSlugs={topicSlugs} id="tendances" titleClass={sectionTitle} />}

        {anyNews && (
          <p className="m-0 border-t border-line pt-6 text-center text-base text-muted">
            Fin du briefing. <Link href={filHref} className={link}>Toutes les news {period === "7j" ? "des 72 dernières heures" : scopeLabel} dans le fil</Link>
          </p>
        )}
      </Peremption>

      {anyNews && (
        <aside className="hidden w-52 shrink-0 lg:block">
          <nav aria-label="Dans cette édition" className="sticky top-10 flex flex-col gap-1 text-sm">
            <p className="m-0 mb-2 text-xs font-semibold uppercase tracking-widest text-subtle">Dans cette édition</p>
            {toc}
          </nav>
        </aside>
      )}
    </div>
  );
}
