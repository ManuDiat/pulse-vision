import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, MetaLine, describe, type Cluster } from "@/components/NewsCard";
import { CardText } from "@/components/CardText";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { CollectAlerts, formatTime, getCollectStatus } from "@/components/CollectStatus";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";

export const dynamic = "force-dynamic";

// Le Briefing couvre les dernières 24 h : quelques incontournables, ce qui chauffe, puis un
// aperçu par thème. Tout est tiré des notes et résumés déjà calculés, rien n'est généré ici.
const WINDOW_HOURS = 24;
const MUST_COUNT = 3;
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

function Brief({ c, isNew, size = "sm" }: { c: Cluster; isNew: boolean; size?: "sm" | "md" }) {
  const d = describe(c);
  return (
    <CardText
      href={d.href}
      title={c.title}
      excerpt={firstSentence(d.excerpt)}
      titleFr={c.title_fr}
      summaryFr={firstSentence(c.summary_fr, 220)}
      why={c.why_fr}
      size={size}
      meta={<MetaLine hot={d.hot} isNew={isNew} parts={[d.when, d.sourceLine]} />}
    />
  );
}

export default async function Briefing() {
  const supabase = db();
  const jar = await cookies();
  const prevVisit = previousVisit(Date.now(), jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const since = new Date(Date.now() - WINDOW_HOURS * 3600_000).toISOString();

  const [{ data, error }, { data: categories }, status] = await Promise.all([
    supabase
      .from("clusters")
      .select(CLUSTER_SELECT)
      .gte("latest_at", since)
      .gt("source_count", 0)
      .or("verdict.is.null,verdict.eq.1")
      .order("relevance", { ascending: false, nullsFirst: false })
      .order("popularity", { ascending: false })
      .limit(500),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    getCollectStatus(),
  ]);

  const all = (data ?? []) as unknown as Cluster[];
  const isNew = (c: Cluster) => prevVisit !== null && new Date(c.first_seen_at).getTime() > prevVisit;
  const scored = all.filter((c) => c.scored_at).sort(byRelevance);
  const must = scored.slice(0, MUST_COUNT);
  const taken = new Set(must.map((c) => c.id));
  const hot = all
    .filter((c) => !taken.has(c.id) && describe(c).hot)
    .sort((a, b) => b.source_count - a.source_count || b.popularity - a.popularity)
    .slice(0, HOT_COUNT);
  for (const c of hot) taken.add(c.id);
  const themes = (categories ?? [])
    .map((cat) => {
      const items = scored.filter((c) => c.category === cat.slug);
      return { ...cat, total: items.length, items: items.filter((c) => !taken.has(c.id)).slice(0, PER_THEME) };
    })
    .filter((t) => t.total > 0);
  const newCount = prevVisit === null ? null : all.filter(isNew).length;
  const pending = all.length - scored.length;
  const [lead, ...others] = must;
  const leadInfo = lead ? describe(lead) : null!;
  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  // Un thème dont tous les sujets sont déjà plus haut n'apparaît que dans le sommaire
  const themeBlocks = themes.filter((t) => t.items.length > 0);

  const today = new Date().toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" });
  const section = "m-0 text-xs font-semibold uppercase tracking-widest text-muted";

  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:gap-12">
      <div className="flex min-w-0 flex-1 flex-col gap-10">
        <CollectAlerts s={status} />

        <header className="flex flex-col gap-2.5">
          <p className="m-0 text-[13px] font-semibold uppercase tracking-widest text-accent">{today}</p>
          <h1 className="m-0 font-serif text-4xl font-bold leading-tight md:text-5xl">Ton briefing du jour</h1>
          <p className="m-0 text-[15px] text-muted">
            {[
              newCount !== null ? `${newCount} nouveau${newCount > 1 ? "x" : ""} sujet${newCount > 1 ? "s" : ""} depuis ta dernière visite` : `${all.length} sujets sur ${WINDOW_HOURS} h`,
              status.lastAt ? `dernière collecte à ${formatTime(status.lastAt)}` : null,
              pending > 0 ? `${pending} en attente de résumé` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </header>

        {error && <p className="text-rose-300">Erreur de lecture de la base : {error.message}</p>}
        {!lead && !error && (
          <p className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            Pas encore de sujet noté sur les dernières {WINDOW_HOURS} h. <Link href="/fil" className="text-accent">Voir le fil</Link>
          </p>
        )}

        {lead && (
          <section id="incontournables" aria-labelledby="h-must" className="flex scroll-mt-24 flex-col gap-4">
            <h2 id="h-must" className={section}>À ne pas rater</h2>
            <article className="rounded-2xl border border-line bg-card p-6 md:p-7">
              <CardText
                href={leadInfo.href}
                title={lead.title}
                excerpt={leadInfo.excerpt}
                titleFr={lead.title_fr}
                summaryFr={lead.summary_fr}
                why={lead.why_fr}
                size="lg"
                meta={
                  <MetaLine
                    hot={leadInfo.hot}
                    isNew={isNew(lead)}
                    parts={[
                      lead.category && <span className="font-semibold text-accent">{catName.get(lead.category)}</span>,
                      leadInfo.when,
                      leadInfo.sourceLine,
                    ]}
                  />
                }
              >
                <span className="ml-auto">
                  <FeedbackButtons clusterId={lead.id} verdict={lead.verdict} />
                </span>
              </CardText>
            </article>
            {others.length > 0 && (
              <div className="grid gap-4 md:grid-cols-2">
                {others.map((c) => (
                  <article key={c.id} className="rounded-2xl border border-line bg-card p-5">
                    <Brief c={c} isNew={isNew(c)} />
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {hot.length > 0 && (
          <section id="chaud" aria-labelledby="h-hot" className="flex scroll-mt-24 flex-col gap-4">
            <h2 id="h-hot" className={section}>Chaud en ce moment</h2>
            <div className="flex flex-col divide-y divide-line border-y border-line">
              {hot.map((c) => (
                <div key={c.id} className="py-4">
                  <Brief c={c} isNew={isNew(c)} />
                </div>
              ))}
            </div>
          </section>
        )}

        {themeBlocks.length > 0 && (
          <section id="themes" aria-labelledby="h-themes" className="flex scroll-mt-24 flex-col gap-5">
            <h2 id="h-themes" className={section}>Par thème</h2>
            <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
              {themeBlocks.map((t) => (
                <div key={t.slug} id={`theme-${t.slug}`} className="flex scroll-mt-24 flex-col gap-4 border-t border-line-strong pt-4">
                  <h3 className="m-0 text-[15px] font-semibold">
                    {t.name} <span className="font-normal text-subtle">· {t.total} sujet{t.total > 1 ? "s" : ""}</span>
                  </h3>
                  {t.items.map((c) => (
                    <Brief key={c.id} c={c} isNew={isNew(c)} />
                  ))}
                  <Link href={`/fil?cat=${encodeURIComponent(t.slug)}&periode=24h&tri=pourmoi`} className="text-sm text-accent hover:text-accent-fg">
                    {t.total > 1 ? `Voir les ${t.total} sujets` : "Voir dans le fil"}
                  </Link>
                </div>
              ))}
            </div>
          </section>
        )}

        {lead && (
          <p className="rounded-2xl border border-dashed border-line-strong px-6 py-5 text-center text-[15px] text-muted">
            Tu es à jour. <Link href="/fil" className="text-accent hover:text-accent-fg">Ouvrir le fil complet</Link>
          </p>
        )}
      </div>

      {lead && (
        <aside className="hidden w-56 shrink-0 lg:block">
          <nav aria-label="Sommaire" className="sticky top-10 flex flex-col gap-3 text-sm">
            <p className="m-0 text-xs font-semibold uppercase tracking-widest text-subtle">Sommaire</p>
            <a href="#incontournables" className="text-fg hover:text-accent-fg">
              À ne pas rater <span className="text-subtle">{must.length}</span>
            </a>
            {hot.length > 0 && (
              <a href="#chaud" className="text-fg hover:text-accent-fg">
                Chaud en ce moment <span className="text-subtle">{hot.length}</span>
              </a>
            )}
            {themes.map((t) => (
              <a key={t.slug} href={t.items.length > 0 ? `#theme-${t.slug}` : `/fil?cat=${encodeURIComponent(t.slug)}&periode=24h&tri=pourmoi`} className="text-fg hover:text-accent-fg">
                {t.name} <span className="text-subtle">{t.total}</span>
              </a>
            ))}
          </nav>
        </aside>
      )}
    </div>
  );
}
