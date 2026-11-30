import Link from "next/link";
import { IconEmpty, IconExternal, IconFollow, IconMilestone, IconBriefing, IconTrendUp } from "@/components/Icons";
import { ThemeMonths, type ThemeMonthRow } from "@/components/ThemeMonths";
import { getBrief, listBriefs, paragraphs } from "@/lib/briefs";
import { getCategories } from "@/lib/shared-reads";
import { db } from "@/lib/supabase";
import { formatWeek } from "@/lib/trends";

export const dynamic = "force-dynamic";

const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
const MONTHS = 12;

/**
 * News par thème et par mois sur 12 mois : compteurs de mémoire longue pour les jours archivés,
 * comptage direct pour les jours récents (theme_months, migration 0055). null si la lecture échoue.
 */
async function themeMonths(): Promise<{ months: string[]; covered: number[]; rows: ThemeMonthRow[] } | null> {
  const [{ data, error }, { data: categories }] = await Promise.all([db().rpc("theme_months", { p_months: MONTHS }), getCategories()]);
  if (error || !Array.isArray(data)) return null;
  const now = new Date();
  const months = Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (MONTHS - 1 - i), 1)).toISOString().slice(0, 10));
  const index = new Map(months.map((m, i) => [m, i]));
  // Jours couverts par mois (ligne sans thème) : 0 = pas de données ce mois-là, affiché comme tel et non comme zéro
  const covered = Array<number>(MONTHS).fill(0);
  const counts = new Map<string, number[]>();
  for (const r of data as { month: string; category: string | null; news: number; covered_days: number | null }[]) {
    const i = index.get(String(r.month).slice(0, 10));
    if (i === undefined) continue;
    if (!r.category) {
      covered[i] += Number(r.covered_days) || 0;
      continue;
    }
    const c = counts.get(r.category) ?? Array<number>(MONTHS).fill(0);
    c[i] += Number(r.news) || 0;
    counts.set(r.category, c);
  }
  const rows = categories
    .filter((c) => counts.has(c.slug))
    .map((c) => ({ slug: c.slug, name: c.name, counts: counts.get(c.slug)!.map((n, i) => (covered[i] ? n : null)) }));
  return rows.length ? { months, covered, rows } : null;
}

/** Bilans de la semaine écrits par l'IA chaque lundi, gardés pour toujours. */
export default async function Bilans({ searchParams }: { searchParams: Promise<{ semaine?: string }> }) {
  const { semaine } = await searchParams;
  const week = semaine && /^\d{4}-\d{2}-\d{2}$/.test(semaine) ? semaine : undefined;
  const [brief, all, long] = await Promise.all([getBrief(week), listBriefs(), themeMonths()]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row lg:gap-14">
      <article className="flex min-w-0 max-w-3xl flex-1 flex-col gap-8">
        <header className="flex flex-col gap-3">
          <p className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-accent">
            <IconBriefing size={16} />
            {brief ? `Bilan de la semaine du ${formatWeek(brief.week_start)}` : "Bilan de la semaine"}
          </p>
          <h1 className="m-0 font-serif text-4xl/[44px] font-bold">{brief?.title ?? "Pas encore de bilan"}</h1>
        </header>

        {!brief && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
            <IconEmpty size={24} className="text-subtle" />
            <p className="m-0 max-w-prose">
              {week
                ? "Aucun bilan pour cette semaine."
                : "Le premier bilan sera écrit lundi à 8 h : un résumé de la semaine, ses temps forts, un mot par sujet suivi et les dates clés repérées."}
            </p>
          </div>
        )}

        {brief && (
          <>
            <div className="flex flex-col gap-4 font-serif text-lg/8 text-body">
              {paragraphs(brief.summary).map((p, i) => (
                <p key={i} className="m-0">{p}</p>
              ))}
            </div>

            {brief.highlights.length > 0 && (
              <section aria-labelledby="h-temps-forts" className="flex flex-col gap-3">
                <h2 id="h-temps-forts" className="m-0 font-sans text-lg font-semibold text-fg">Temps forts</h2>
                <ol className="m-0 flex list-none flex-col divide-y divide-line p-0">
                  {brief.highlights.map((h, i) => (
                    <li key={h.cluster_id} className="flex gap-4 py-4">
                      <span className="w-6 shrink-0 pt-0.5 font-serif text-xl font-bold tabular-nums text-accent" aria-hidden="true">{i + 1}</span>
                      <div className="flex min-w-0 flex-col gap-1">
                        <h3 className="m-0 font-serif text-lg/7 font-semibold">
                          {h.url ? (
                            <a href={h.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                              {h.title}
                              <IconExternal size={14} className="ml-1.5 inline align-baseline text-subtle" />
                            </a>
                          ) : (
                            h.title
                          )}
                        </h3>
                        {h.why && <p className="m-0 text-sm/6 text-muted">{h.why}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {brief.topics.length > 0 && (
              <section aria-labelledby="h-suivis" className="flex flex-col gap-3">
                <h2 id="h-suivis" className="m-0 font-sans text-lg font-semibold text-fg">Tes sujets suivis</h2>
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {brief.topics.map((t) => (
                    <li key={t.topic_id} className="flex gap-2.5 text-base/7 text-body">
                      <IconFollow size={18} className="mt-1 shrink-0 text-accent" />
                      <span>
                        <span className="font-semibold text-fg">{t.name}</span> : {t.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {brief.milestones_added > 0 && (
              <p className="m-0 inline-flex items-center gap-2 text-sm text-muted">
                <IconMilestone size={16} className="text-accent" />
                {brief.milestones_added} date{brief.milestones_added > 1 ? "s" : ""} clé{brief.milestones_added > 1 ? "s" : ""} ajoutée{brief.milestones_added > 1 ? "s" : ""} à la frise.
                <Link href="/frise" className={link}>Voir la frise</Link>
              </p>
            )}
          </>
        )}

        {long && (
          <section aria-labelledby="h-long" className="flex flex-col gap-3 border-t border-line pt-8">
            <div className="flex flex-col gap-1">
              <h2 id="h-long" className="m-0 inline-flex items-center gap-2 font-sans text-lg font-semibold text-fg">
                <IconTrendUp size={18} className="text-accent" />
                Sur douze mois : les thèmes mois par mois
              </h2>
              <p className="m-0 text-sm text-subtle">
                Nombre de news par thème et par mois, même échelle pour tous ; le mois en cours est en clair, un mois sans données est marqué d&apos;un trait pointillé. Au-delà de 30 jours, les compteurs viennent de la mémoire longue.
              </p>
            </div>
            <ThemeMonths months={long.months} covered={long.covered} rows={long.rows} />
          </section>
        )}
      </article>

      {all.length > 0 && (
        <aside className="w-full shrink-0 lg:w-60">
          <nav aria-label="Bilans précédents" className="flex flex-col gap-1 text-sm lg:sticky lg:top-10">
            <p className="m-0 mb-2 text-xs font-semibold uppercase tracking-widest text-subtle">Tous les bilans</p>
            {all.map((b) => {
              const active = b.week_start === brief?.week_start;
              return (
                <Link
                  key={b.week_start}
                  href={`/bilans?semaine=${b.week_start}`}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-9 flex-col justify-center rounded-md px-2 py-1.5 ${active ? "bg-card text-fg" : "text-muted hover:text-fg"}`}
                >
                  <span className="font-semibold">Semaine du {formatWeek(b.week_start)}</span>
                  <span className="truncate text-subtle">{b.title}</span>
                </Link>
              );
            })}
          </nav>
        </aside>
      )}
    </div>
  );
}
