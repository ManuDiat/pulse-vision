import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, CardFooter, MetaLine, describe, topicsOf, type Cluster } from "@/components/NewsCard";
import { getTopics, topicMap, type TopicMap } from "@/lib/topics";
import { CardText } from "@/components/CardText";
import { IconEmpty, IconError } from "@/components/Icons";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { formatWeek, getTrends } from "@/lib/trends";
import { getBrief, paragraphs } from "@/lib/briefs";
import { TrendsSection } from "@/components/Trends";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { BubbleLegend, BubbleMap, colorOf, type Bubble } from "@/components/BubbleMap";
import { BriefRow, MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { Suites } from "@/components/Suites";
import { LIGHT_SELECT, buildTiers, chunks, fetchPaged, rankRows, type LightRow, type Ranked } from "@/lib/tiers";
import type { Magnitude } from "@/lib/magnitude";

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
const BUBBLES_MAX = { short: 12, week: 18 };
/** Pépites X : posts X sans article de presse, choisis d'abord selon tes goûts */
const GEMS_COUNT = 5;
const RANK: Record<Magnitude, number> = { majeure: 2, notable: 1, mineure: 0 };

/** Première phrase d'un texte, raccourcie, pour les brèves. */
function firstSentence(text: string | null, max = 180): string | null {
  if (!text) return null;
  const m = text.match(/^.{20,}?[.!?](\s|$)/);
  const s = (m ? m[0] : text).trim();
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s;
}

/** Une brève : titre, infos, une phrase, puis scores et avis (toujours, pour pouvoir trier sur place). */
function Brief({ c, isNew, category, full, topics }: { c: Cluster; isNew: boolean; category?: string; full?: boolean; topics: TopicMap }) {
  const d = describe(c);
  return (
    <CardText
      href={d.href}
      title={d.title}
      excerpt={firstSentence(d.excerpt)}
      titleFr={c.title_fr}
      summaryFr={firstSentence(c.summary_fr, 220)}
      originalIsFrench={d.originalIsFrench}
      why={c.why_fr}
      whyMode={full ? "always" : "fr"}
      size="sm"
      as="h3"
      meta={<MetaLine d={d} category={category} isNew={isNew} topics={topicsOf(c, topics)} />}
    >
      <CardFooter c={c} d={d} details={false} />
    </CardText>
  );
}

type Params = { periode?: string | string[]; theme?: string | string[] };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Un rond par dossier présent dans la période, sinon par news seule */
function toBubbles(rows: Ranked[], dossierNames: Map<number, string>, shown: Set<number>, max: number): Bubble[] {
  const groups = new Map<string, Ranked[]>();
  for (const r of rows) {
    const key = r.dossier_id != null ? `d${r.dossier_id}` : `n${r.id}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const all = [...groups.entries()].map(([key, items]) => {
    const sorted = [...items].sort((a, b) => RANK[b.m] - RANK[a.m] || b.weight - a.weight || b.forMe - a.forMe);
    const top = sorted[0];
    return {
      key,
      name: (key.startsWith("d") && dossierNames.get(top.dossier_id!)) || sorted.find((i) => i.title_fr?.trim())?.title_fr || "Sans titre",
      category: top.category,
      magnitude: top.m,
      weight: top.weight,
      // Vers un épisode affiché dans la liste, sinon vers « En bref »
      href: (() => {
        const target = sorted.find((i) => shown.has(i.id));
        return target ? `#n-${target.id}` : "#bref";
      })(),
      editors: Math.max(...sorted.map((i) => i.editors)),
      items: sorted.map((i) => ({ id: i.id, title: i.title_fr ?? "", weight: i.weight, editors: i.editors })),
      forMe: top.forMe,
    };
  });
  // D'abord les affaires qui comptent ; s'il en manque, les news les plus proches des goûts
  const order = (a: (typeof all)[number], b: (typeof all)[number]) =>
    RANK[b.magnitude] - RANK[a.magnitude] || b.weight + b.items.length * 0.3 - (a.weight + a.items.length * 0.3) || b.forMe - a.forMe;
  const strong = all.filter((b) => b.magnitude !== "mineure").sort(order);
  const filler = all.filter((b) => b.magnitude === "mineure").sort((a, b) => b.forMe - a.forMe);
  return [...strong, ...filler.slice(0, Math.max(0, 6 - strong.length))].slice(0, max);
}

export default async function Briefing({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const asked = one(p.periode);
  const period: Period = asked && Object.hasOwn(PERIODS, asked) ? (asked as Period) : DEFAULT_PERIOD;
  const [periodLabel, hours] = PERIODS[period];
  const supabase = db();
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const since = new Date(Date.now() - hours * 3600_000).toISOString();

  const { data: categories } = await supabase.from("categories").select("slug, name").eq("active", true).order("position");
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
    const { data: light, error } = await fetchPaged<LightRow & { kind: string | null; scored_at: string | null }>((from, to) =>
      inWindow(supabase.from("clusters").select(`${LIGHT_SELECT}, kind, scored_at`))
        .eq("x_only", false)
        .order("first_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    );
    if (error) return { error, rows: [] as Ranked[], pending: 0, total: 0, names: new Map<number, string>() };
    // Les dépôts de code bruts restent dans le fil ; les news pas encore notées attendent leur résumé
    const usable = light.filter((c) => c.scored_at && c.kind !== "depot");
    const ranked = await rankRows(supabase, usable, hours);
    if (ranked.error) return { error: ranked.error, rows: [] as Ranked[], pending: 0, total: 0, names: new Map<number, string>() };
    const dossierIds = [...new Set(usable.map((c) => c.dossier_id).filter((d): d is number => d != null))];
    const names = new Map<number, string>();
    // Un nom manquant n'empêche pas de grouper : on prend alors le titre de l'épisode principal
    for (const part of chunks(dossierIds)) {
      const { data: ds } = await supabase.from("dossiers").select("id, title_fr").in("id", part);
      for (const d of (ds ?? []) as { id: number; title_fr: string }[]) names.set(d.id, d.title_fr);
    }
    return { error: null, rows: ranked.rows, pending: light.filter((c) => !c.scored_at).length, total: light.length, names };
  };

  const [main, gemsRes, status, topicList, trends, brief] = await Promise.all([
    loadMain(),
    inWindow(supabase.from("clusters").select(CLUSTER_SELECT))
      .eq("x_only", true)
      .not("scored_at", "is", null)
      .order("relevance", { ascending: false, nullsFirst: false })
      .order("popularity", { ascending: false })
      .limit(GEMS_COUNT),
    getCollectStatus(),
    getTopics(),
    getTrends(),
    getBrief(),
  ]);
  const tiersRes = main.error ? { tiers: null, error: main.error } : await buildTiers(supabase, main.rows, TIER_LIMITS);
  const tiers = tiersRes.tiers;
  const error = main.error ?? tiersRes.error;
  const shown = new Set(tiers ? [...tiers.une, ...tiers.pourToi, ...tiers.notables, ...tiers.brief].map((c) => c.id) : []);
  const bubbles = toBubbles(main.rows, main.names, shown, period === "7j" ? BUBBLES_MAX.week : BUBBLES_MAX.short);
  const tMap = topicMap(topicList);
  const topicSlugs = new Map(topicList.map((t) => [String(t.id), t.slug]));
  const gems = (gemsRes.data ?? []) as unknown as Cluster[];

  const isNew = (c: Cluster) => prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit;
  const [lead, ...une] = tiers?.une ?? [];
  const leadInfo = lead ? describe(lead) : null;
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
    gems.length > 0 && ["pepites", "Pépites X", gems.length],
    brief && !theme && ["bilan", "Bilan de la semaine", null],
    !theme && ["tendances", "Tendances de la semaine", null],
  ].filter(Boolean) as [string, string, number | null][];
  const toc = sections.map(([id, label, n]) => (
    <a key={id} href={`#${id}`} className={tocItem}>
      {label} {n != null && <span className="text-subtle">{n}</span>}
    </a>
  ));
  const anyNews = !!tiers && (tiers.une.length || tiers.pourToi.length || tiers.notables.length || tiers.brief.length);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row lg:gap-14">
      <div className="flex min-w-0 max-w-3xl flex-1 flex-col gap-10">
        <CollectAlerts s={status} />

        <header className="flex flex-col gap-3">
          <p className="m-0 text-sm font-semibold uppercase tracking-widest text-accent">{today}</p>
          <h1 className="m-0 font-serif text-4xl/10 font-bold md:text-5xl/[52px]">Ton briefing</h1>
          <p className="m-0 text-base text-muted">
            {[
              `${shownCount} news ${scopeLabel}${theme ? ` en ${theme.name}` : ""}`,
              newCount !== null && newCount > 0 ? `${newCount} depuis ta dernière visite` : null,
              status.lastAt ? `collecte de ${formatTime(status.lastAt)}` : null,
              main.pending > 0 ? `${main.pending} résumé${main.pending > 1 ? "s" : ""} en préparation` : null,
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
        {!anyNews && !error && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            <IconEmpty size={24} className="text-subtle" />
            <p className="m-0">
              {main.total === 0
                ? `Aucune news publiée ${scopeLabel}${theme ? ` en ${theme.name}` : ""} pour l'instant.`
                : `${main.pending} news en attente de résumé : elles apparaîtront ici après la prochaine notation.`}
            </p>
            {period !== "7j" && (
              <Link href={href({ periode: period === "24h" ? "7j" : "24h" })} className={link}>
                Élargir à {period === "24h" ? "7 jours" : "24 h"}
              </Link>
            )}
          </div>
        )}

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
                <BubbleMap bubbles={bubbles} label={`Carte des affaires ${scopeLabel}`} />
              </div>
              <div className="sm:hidden">
                <BubbleMap bubbles={bubbles.slice(0, 7)} width={520} height={820} textScale={1.35} label={`Carte des affaires ${scopeLabel}`} />
              </div>
            </div>
            <BubbleLegend categories={theme ? [theme] : cats} />
          </section>
        )}

        {lead && leadInfo && (
          <section id="une" aria-labelledby="h-une" className="flex scroll-mt-24 flex-col gap-4">
            <TierTitle note={`les plus importantes ${scopeLabel}`}>
              <span id="h-une">À la une</span>
            </TierTitle>
            <article id={`n-${lead.id}`} className="scroll-mt-24 rounded-xl border border-accent/40 bg-card p-6 md:p-8">
              <div className="mb-2">
                <MagnitudeBadge m="majeure" />
              </div>
              <CardText
                href={leadInfo.href}
                title={leadInfo.title}
                excerpt={leadInfo.excerpt}
                titleFr={lead.title_fr}
                summaryFr={lead.summary_fr}
                originalIsFrench={leadInfo.originalIsFrench}
                why={lead.why_fr}
                whyMode="always"
                size="lg"
                as="h3"
                meta={<MetaLine d={leadInfo} category={lead.category ? catName.get(lead.category) : null} isNew={isNew(lead)} topics={topicsOf(lead, tMap)} />}
              >
                <CardFooter c={lead} d={leadInfo} />
                <Suites items={tiers?.suites.get(lead.id)} />
              </CardText>
            </article>
            {une.length > 0 && (
              <div className="flex flex-col divide-y divide-line">
                {une.map((c) => (
                  <div key={c.id} id={`n-${c.id}`} className="scroll-mt-24 py-5">
                    <div className="mb-1.5">
                      <MagnitudeBadge m="majeure" />
                    </div>
                    <Brief topics={tMap} c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} full />
                    <Suites items={tiers?.suites.get(c.id)} />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tiers && tiers.pourToi.length > 0 && (
          <section id="pour-toi" aria-label="Pour toi" className="flex scroll-mt-24 flex-col">
            <TierTitle note="dans tes goûts, tes « Intéressant » ou tes suivis">Pour toi</TierTitle>
            <div className="flex flex-col divide-y divide-line">
              {tiers.pourToi.map((c) => (
                <div key={c.id} id={`n-${c.id}`} className="scroll-mt-24 py-5">
                  <div className="mb-1.5">
                    <MagnitudeBadge m={tiers.mag.get(c.id) ?? "mineure"} />
                  </div>
                  <Brief topics={tMap} c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} />
                  <Suites items={tiers.suites.get(c.id)} />
                </div>
              ))}
            </div>
          </section>
        )}

        {tiers && tiers.notables.length > 0 && (
          <section id="notables" aria-label="Notables" className="flex scroll-mt-24 flex-col">
            <TierTitle>Notables</TierTitle>
            <div className="flex flex-col divide-y divide-line">
              {tiers.notables.map((c) => (
                <div key={c.id} id={`n-${c.id}`} className="scroll-mt-24 py-5">
                  <div className="mb-1.5">
                    <MagnitudeBadge m={tiers.mag.get(c.id) ?? "notable"} />
                  </div>
                  <Brief topics={tMap} c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} />
                  <Suites items={tiers.suites.get(c.id)} />
                </div>
              ))}
            </div>
          </section>
        )}

        {tiers && tiers.brief.length > 0 && (
          <section id="bref" aria-label="En bref" className="flex scroll-mt-24 flex-col">
            <TierTitle note={`${tiers.briefTotal} autres news, les plus récentes d'abord`}>En bref</TierTitle>
            <div className="flex flex-col">
              {tiers.brief.slice(0, BRIEF_SHOWN).map((c) => (
                <div key={c.id} id={`n-${c.id}`} className="scroll-mt-24">
                  <BriefRow c={c} />
                </div>
              ))}
            </div>
            {tiers.brief.length > BRIEF_SHOWN && (
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm text-accent [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Voir les {tiers.brief.length - BRIEF_SHOWN} suivantes</span>
                  <span className="hidden group-open:inline">Masquer</span>
                </summary>
                <div className="flex flex-col">
                  {tiers.brief.slice(BRIEF_SHOWN).map((c) => (
                    <div key={c.id} id={`n-${c.id}`} className="scroll-mt-24">
                      <BriefRow c={c} />
                    </div>
                  ))}
                </div>
              </details>
            )}
            {tiers.briefTotal > tiers.brief.length && (
              <Link href={filHref + "&tri=recent"} className={`mt-2 w-fit text-sm ${link}`}>
                Toutes les news dans le fil
              </Link>
            )}
          </section>
        )}

        {gems.length > 0 && (
          <section id="pepites" aria-labelledby="h-gems" className="flex scroll-mt-24 flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="h-gems" className={sectionTitle}>Pépites X</h2>
              <Link href={`/fil?vue=tweets&periode=${filPeriod}&tri=pertinence`} className={`text-sm ${link}`}>
                Toutes les pépites
              </Link>
            </div>
            <p className="m-0 text-sm text-muted">Posts X sans article de presse : tips et infos de première main, choisis selon tes goûts.</p>
            <div className="flex flex-col divide-y divide-line">
              {gems.map((c) => (
                <div key={c.id} className="py-5">
                  <Brief topics={tMap} c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} />
                </div>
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
      </div>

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
