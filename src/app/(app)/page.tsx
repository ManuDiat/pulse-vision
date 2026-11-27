import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, MetaLine, SourceDetails, describe, type Cluster } from "@/components/NewsCard";
import { CardText } from "@/components/CardText";
import { ScoreBars } from "@/components/ScoreBars";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";

export const dynamic = "force-dynamic";

// Le Briefing est une édition finie des dernières 24 h : la une et les incontournables,
// ce qui chauffe, puis un aperçu par thème. Rien n'est généré ici : tout vient de la notation.
const WINDOW_HOURS = 24;
const MAX_AGE_HOURS = 72;
const MUST_COUNT = 4;
const HOT_COUNT = 3;
const PER_THEME = 3;

/** Première phrase d'un texte, raccourcie, pour les brèves. */
function firstSentence(text: string | null, max = 180): string | null {
  if (!text) return null;
  const m = text.match(/^.{20,}?[.!?](\s|$)/);
  const s = (m ? m[0] : text).trim();
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s;
}

const byRelevance = (a: Cluster, b: Cluster) =>
  (b.relevance ?? -1) - (a.relevance ?? -1) || b.popularity - a.popularity || b.id - a.id;

/** Une brève : titre, infos, une phrase. Les scores et l'avis seulement si demandés. */
function Brief({ c, isNew, category, full }: { c: Cluster; isNew: boolean; category?: string; full?: boolean }) {
  const d = describe(c);
  return (
    <CardText
      href={d.href}
      title={c.title}
      excerpt={firstSentence(d.excerpt)}
      titleFr={c.title_fr}
      summaryFr={firstSentence(c.summary_fr, 220)}
      originalIsFrench={d.originalIsFrench}
      why={c.why_fr}
      whyMode={full ? "always" : "fr"}
      size="sm"
      as="h3"
      meta={<MetaLine d={d} category={category} isNew={isNew} />}
    >
      {full && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ScoreBars relevance={c.relevance} popularity={c.popularity} />
          <FeedbackButtons clusterId={c.id} verdict={c.verdict} />
        </div>
      )}
    </CardText>
  );
}

export default async function Briefing() {
  const supabase = db();
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const since = new Date(Date.now() - WINDOW_HOURS * 3600_000).toISOString();
  const maxAge = new Date(Date.now() - MAX_AGE_HOURS * 3600_000).toISOString();

  const [{ data, error }, { data: categories }, status] = await Promise.all([
    supabase
      .from("clusters")
      .select(CLUSTER_SELECT)
      .gte("latest_at", since)
      .gte("first_at", maxAge)
      .gt("source_count", 0)
      .or("verdict.is.null,verdict.eq.1")
      .order("relevance", { ascending: false, nullsFirst: false })
      .order("popularity", { ascending: false })
      .limit(1000),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    getCollectStatus(),
  ]);

  const all = (data ?? []) as unknown as Cluster[];
  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const isNew = (c: Cluster) => prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit;
  const scored = all.filter((c) => c.scored_at).sort(byRelevance);
  const [lead, ...must] = scored.slice(0, MUST_COUNT);
  const taken = new Set([lead, ...must].filter(Boolean).map((c) => c.id));
  const hot = all
    .filter((c) => !taken.has(c.id) && describe(c).hot)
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

  const today = new Date().toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" });
  const sectionTitle = "m-0 font-sans text-lg/7 font-semibold text-fg";
  const leadInfo = lead ? describe(lead) : null;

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
        </header>

        {error && <p className="text-rose-300">Briefing indisponible : {error.message}</p>}
        {!lead && !error && (
          <p className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            Sujets collectés, résumés en préparation. <Link href="/fil" className="text-accent underline-offset-4 hover:underline">Ouvrir le fil</Link>
          </p>
        )}

        {lead && leadInfo && (
          <section id="incontournables" aria-labelledby="h-must" className="flex scroll-mt-24 flex-col gap-4">
            <h2 id="h-must" className={sectionTitle}>À ne pas rater</h2>
            <article className="rounded-xl border border-line bg-card p-6 md:p-8">
              <CardText
                href={leadInfo.href}
                title={lead.title}
                excerpt={leadInfo.excerpt}
                titleFr={lead.title_fr}
                summaryFr={lead.summary_fr}
                originalIsFrench={leadInfo.originalIsFrench}
                why={lead.why_fr}
                whyMode="always"
                size="lg"
                as="h3"
                meta={<MetaLine d={leadInfo} category={lead.category ? catName.get(lead.category) : null} isNew={isNew(lead)} />}
              >
                <div className="flex flex-col gap-3">
                  <ScoreBars relevance={lead.relevance} popularity={lead.popularity} />
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <SourceDetails c={lead} d={leadInfo} />
                    <FeedbackButtons clusterId={lead.id} verdict={lead.verdict} />
                  </div>
                </div>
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
                      <Brief c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} full />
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
                  <Brief c={c} isNew={isNew(c)} category={c.category ? catName.get(c.category) : undefined} />
                </div>
              ))}
            </div>
          </section>
        )}

        {themes.length > 0 && (
          <section id="themes" aria-labelledby="h-themes" className="flex scroll-mt-24 flex-col gap-6">
            <h2 id="h-themes" className={sectionTitle}>Par thème</h2>
            {themes.map((t) => (
              <div key={t.slug} id={`theme-${t.slug}`} className="flex scroll-mt-24 flex-col border-t border-line-strong pt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="m-0 text-sm font-semibold uppercase tracking-wider text-muted">{t.name}</h3>
                  <Link href={`/fil?cat=${encodeURIComponent(t.slug)}&periode=24h&tri=pourmoi`} className="text-sm text-accent underline-offset-4 hover:underline">
                    Tous les sujets du thème
                  </Link>
                </div>
                <div className="flex flex-col divide-y divide-line">
                  {t.items.map((c) => (
                    <div key={c.id} className="py-5">
                      <Brief c={c} isNew={isNew(c)} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {lead && (
          <p className="m-0 border-t border-line pt-6 text-center text-base text-muted">
            Fin du briefing. <Link href="/fil" className="text-accent underline-offset-4 hover:underline">Ouvrir le fil complet</Link>
          </p>
        )}
      </div>

      {lead && (
        <aside className="hidden w-52 shrink-0 lg:block">
          <nav aria-label="Dans cette édition" className="sticky top-10 flex flex-col gap-1 text-sm">
            <p className="m-0 mb-2 text-xs font-semibold uppercase tracking-widest text-subtle">Dans cette édition</p>
            <a href="#incontournables" className="rounded-md py-1.5 text-muted hover:text-fg">
              À ne pas rater <span className="text-subtle">{1 + must.length}</span>
            </a>
            {hot.length > 0 && (
              <a href="#chaud" className="rounded-md py-1.5 text-muted hover:text-fg">
                Chaud en ce moment <span className="text-subtle">{hot.length}</span>
              </a>
            )}
            {themes.map((t) => (
              <a key={t.slug} href={`#theme-${t.slug}`} className="rounded-md py-1.5 text-muted hover:text-fg">
                {t.name} <span className="text-subtle">{t.items.length}</span>
              </a>
            ))}
          </nav>
        </aside>
      )}
    </div>
  );
}
