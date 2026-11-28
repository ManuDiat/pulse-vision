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

export const dynamic = "force-dynamic";

// Le Briefing est une édition finie des dernières 24 h : la une et les incontournables,
// ce qui chauffe, puis un aperçu par thème. Rien n'est généré ici : tout vient de la notation.
// Règle : un sujet entre dans le Briefing s'il est apparu (publié, ou repéré quand la source
// ne donne pas de date) dans les 24 dernières heures. Une reprise récente d'une vieille news ne suffit pas.
const WINDOW_HOURS = 24;
const MUST_COUNT = 4;
const HOT_COUNT = 3;
const PER_THEME = 3;
/** Pépites X : posts X sans article de presse, choisis d'abord selon tes goûts */
const GEMS_COUNT = 5;

/** Première phrase d'un texte, raccourcie, pour les brèves. */
function firstSentence(text: string | null, max = 180): string | null {
  if (!text) return null;
  const m = text.match(/^.{20,}?[.!?](\s|$)/);
  const s = (m ? m[0] : text).trim();
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s;
}

const byPopularity = (a: Cluster, b: Cluster) =>
  b.popularity - a.popularity || (b.relevance ?? -1) - (a.relevance ?? -1) || b.id - a.id;

const byRelevance = (a: Cluster, b: Cluster) =>
  (b.relevance ?? -1) - (a.relevance ?? -1) || b.popularity - a.popularity || b.id - a.id;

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

type View = "pertinence" | "popularite";

export default async function Briefing({ searchParams }: { searchParams: Promise<{ vue?: string | string[] }> }) {
  const view: View = (await searchParams).vue === "popularite" ? "popularite" : "pertinence";
  const supabase = db();
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const since = new Date(Date.now() - WINDOW_HOURS * 3600_000).toISOString();

  const [{ data, error }, { data: categories }, status, topicList, trends, brief] = await Promise.all([
    supabase
      .from("clusters")
      .select(CLUSTER_SELECT)
      .gte("first_at", since)
      .gt("source_count", 0)
      // Avis « Pas pour moi » et news masquées par l'IA (promo, spam, vide) écartés, sauf « Intéressant »
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
      .order("relevance", { ascending: false, nullsFirst: false })
      .order("popularity", { ascending: false })
      .limit(1000),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    getCollectStatus(),
    getTopics(),
    getTrends(),
    getBrief(),
  ]);
  const tMap = topicMap(topicList);
  const topicSlugs = new Map(topicList.map((t) => [String(t.id), t.slug]));

  const all = (data ?? []) as unknown as Cluster[];
  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const isNew = (c: Cluster) => prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit;
  // Les dépôts de code bruts restent dans le fil, pas dans le Briefing
  const scored = all.filter((c) => c.scored_at && c.kind !== "depot" && !c.x_only).sort(view === "popularite" ? byPopularity : byRelevance);
  // Posts X seuls : à part, dans « Pépites X », classés par pertinence pour toi puis par stats
  const gems = all.filter((c) => c.scored_at && c.x_only).sort(byRelevance).slice(0, GEMS_COUNT);
  const [lead, ...must] = scored.slice(0, MUST_COUNT);
  const taken = new Set([lead, ...must].filter(Boolean).map((c) => c.id));
  const hot = all
    .filter((c) => !taken.has(c.id) && c.kind !== "depot" && !c.x_only && describe(c).hot)
    .sort((a, b) => b.source_count - a.source_count || b.popularity - a.popularity)
    .slice(0, HOT_COUNT);
  for (const c of hot) taken.add(c.id);
  const themes = (categories ?? [])
    .map((cat) => {
      const rest = scored.filter((c) => c.category === cat.slug && !taken.has(c.id));
      return { ...cat, more: rest.length, items: rest.slice(0, PER_THEME) };
    })
    .filter((t) => t.items.length > 0);
  const newCount = prevVisit === null ? null : all.filter(isNew).length;
  const pending = all.length - scored.length;

  const mustTitle = view === "popularite" ? "Les plus repris" : "À ne pas rater";
  const today = new Date().toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" });
  const sectionTitle = "m-0 font-sans text-lg/7 font-semibold text-fg";
  const leadInfo = lead ? describe(lead) : null;
  const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
  const tocItem = "flex min-h-9 items-center justify-between gap-3 rounded-md text-muted hover:text-fg";
  const toc = (
    <>
      <a href="#incontournables" className={tocItem}>
        {mustTitle} <span className="text-subtle">{1 + must.length}</span>
      </a>
      {hot.length > 0 && (
        <a href="#chaud" className={tocItem}>
          Chaud en ce moment <span className="text-subtle">{hot.length}</span>
        </a>
      )}
      {gems.length > 0 && (
        <a href="#pepites" className={tocItem}>
          Pépites X <span className="text-subtle">{gems.length}</span>
        </a>
      )}
      {brief && (
        <a href="#bilan" className={tocItem}>
          Bilan de la semaine
        </a>
      )}
      <a href="#tendances" className={tocItem}>
        Tendances de la semaine
      </a>
      {themes.map((t) => (
        <a key={t.slug} href={`#theme-${t.slug}`} className={tocItem}>
          {t.name} <span className="text-subtle">{t.items.length}</span>
        </a>
      ))}
    </>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row lg:gap-14">
      <div className="flex min-w-0 max-w-3xl flex-1 flex-col gap-10">
        <CollectAlerts s={status} />

        <header className="flex flex-col gap-3">
          <p className="m-0 text-sm font-semibold uppercase tracking-widest text-accent">{today}</p>
          <h1 className="m-0 font-serif text-4xl/10 font-bold md:text-5xl/[52px]">Ton briefing</h1>
          <p className="m-0 text-base text-muted">
            {[
              newCount !== null
                ? `${newCount} nouveau${newCount > 1 ? "x" : ""} sujet${newCount > 1 ? "s" : ""} depuis ta dernière visite`
                : `${all.length} sujets sur ${WINDOW_HOURS} h`,
              status.lastAt ? `collecte de ${formatTime(status.lastAt)}` : null,
              pending > 0 ? `${pending} résumé${pending > 1 ? "s" : ""} en préparation` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <nav aria-label="Classer le briefing" className="flex w-fit rounded-lg border border-line-strong p-0.5 text-sm">
            {(
              [
                ["pertinence", "Pour moi", "/"],
                ["popularite", "Les plus repris", "/?vue=popularite"],
              ] as const
            ).map(([v, label, href]) => (
              <Link
                key={v}
                href={href}
                aria-current={view === v ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-md px-3 transition-colors motion-reduce:transition-none ${
                  view === v ? "bg-raised font-semibold text-fg" : "text-muted hover:text-fg"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
        </header>

        {error && (
          <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
            <IconError size={18} className="text-rose-300" />
            Le briefing n&apos;a pas pu être chargé. <Link href="/" className="font-semibold underline underline-offset-4">Réessayer</Link>
          </div>
        )}
        {!lead && !error && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            <IconEmpty size={24} className="text-subtle" />
            <p className="m-0">
              {all.length === 0
                ? `Aucun sujet publié dans les ${WINDOW_HOURS} dernières heures pour l'instant.`
                : `${pending} sujet${pending > 1 ? "s" : ""} en attente de résumé : ils apparaîtront ici après la prochaine notation.`}
            </p>
            <Link href={all.length === 0 ? "/fil?periode=72h" : "/fil?periode=24h"} className={link}>
              {all.length === 0 ? "Voir les sujets des 72 dernières heures" : "Les voir dès maintenant dans le fil"}
            </Link>
          </div>
        )}

        {lead && (
          <details className="group rounded-xl border border-line lg:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-muted [&::-webkit-details-marker]:hidden">
              Dans cette édition
              <span className="text-subtle group-open:hidden">Afficher</span>
              <span className="hidden text-subtle group-open:inline">Masquer</span>
            </summary>
            <nav aria-label="Dans cette édition" className="flex flex-col border-t border-line px-4 py-2 text-sm">{toc}</nav>
          </details>
        )}

        {lead && leadInfo && (
          <section id="incontournables" aria-labelledby="h-must" className="flex scroll-mt-24 flex-col gap-4">
            <h2 id="h-must" className={sectionTitle}>{mustTitle}</h2>
            <article className="rounded-xl border border-line bg-card p-6 md:p-8">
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
              </CardText>
            </article>
            {must.length > 0 && (
              <ol className="m-0 flex list-none flex-col divide-y divide-line p-0">
                {must.map((c, i) => (
                  <li key={c.id} className="flex gap-4 py-6">
                    <span className="w-6 shrink-0 pt-1 font-serif text-xl font-bold tabular-nums text-accent" aria-hidden="true">
                      {i + 2}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Brief topics={tMap} c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} full />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {hot.length > 0 && (
          <section id="chaud" aria-labelledby="h-hot" className="flex scroll-mt-24 flex-col gap-2">
            <h2 id="h-hot" className={sectionTitle}>Chaud en ce moment</h2>
            <div className="flex flex-col divide-y divide-line">
              {hot.map((c) => (
                <div key={c.id} className="py-5">
                  <Brief topics={tMap} c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} />
                </div>
              ))}
            </div>
          </section>
        )}

        {gems.length > 0 && (
          <section id="pepites" aria-labelledby="h-gems" className="flex scroll-mt-24 flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="h-gems" className={sectionTitle}>Pépites X</h2>
              <Link href="/fil?origine=x&periode=24h&tri=pertinence" className={`text-sm ${link}`}>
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

        {lead && brief && (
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

        {lead && <TrendsSection t={trends} topicSlugs={topicSlugs} id="tendances" titleClass={sectionTitle} />}

        {themes.length > 0 && (
          <section id="themes" aria-labelledby="h-themes" className="flex scroll-mt-24 flex-col gap-6">
            <h2 id="h-themes" className={sectionTitle}>Par thème</h2>
            {themes.map((t) => (
              <div key={t.slug} id={`theme-${t.slug}`} className="flex scroll-mt-24 flex-col border-t border-line-strong pt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="m-0 text-sm font-semibold uppercase tracking-wider text-muted">{t.name}</h3>
                  <Link href={`/fil?cat=${encodeURIComponent(t.slug)}&periode=24h&tri=pourmoi`} className={`text-sm ${link}`}>
                    {t.more > t.items.length ? `Les ${t.more} sujets du thème` : "Ouvrir le thème dans le fil"}
                  </Link>
                </div>
                <div className="flex flex-col divide-y divide-line">
                  {t.items.map((c) => (
                    <div key={c.id} className="py-5">
                      <Brief topics={tMap} c={c} isNew={isNew(c)} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {lead && (
          <p className="m-0 border-t border-line pt-6 text-center text-base text-muted">
            Fin du briefing. <Link href="/fil?periode=24h" className={link}>Tous les sujets des dernières 24 h</Link>
          </p>
        )}
      </div>

      {lead && (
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
