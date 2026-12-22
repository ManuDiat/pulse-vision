import Link from "next/link";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { FilterSelect } from "@/components/FilterSelect";
import { FilLink, FilResults, FilTransition } from "@/components/FilTransition";
import { CategoryIcon, IconArchive, IconEmpty, IconError, IconExternal, IconFollow, IconInteresting, IconMilestone, IconNext, IconPrev, IconSearch } from "@/components/Icons";
import { getTopics, topicMap } from "@/lib/topics";
import { formatDay, getMilestones } from "@/lib/milestones";
import { safeHref } from "@/lib/url";

export const dynamic = "force-dynamic";

// Les archives couvrent tout ce que la base garde : 30 jours complets (plus, tant que l'archive froide n'a pas pris
// le relais), les « Intéressant », dossiers et dates clés pour toujours. Au-delà, les news notables restent en
// fiche de mémoire longue (news_memory, migration 0055) et chaque jour entier se relit dans l'archive froide.
const SORTS = { recent: "Récent", pertinence: "Pertinence" } as const;
const PERIODS = { "7j": 7, "30j": 30, "90j": 90, tout: null } as const;
const PERIOD_LABELS: Record<Period, string> = { "7j": "7 derniers jours", "30j": "30 derniers jours", "90j": "90 derniers jours", tout: "Tout" };
const PAGE_SIZE = 30;
type Sort = keyof typeof SORTS;
type Period = keyof typeof PERIODS;
type Params = { q?: string; sujet?: string; cat?: string; tri?: string; periode?: string; avis?: string; page?: string; mpage?: string };

/** Fiche de mémoire longue : une news notable de plus de 30 jours, gardée sans son texte */
type Memory = {
  cluster_id: number;
  first_at: string;
  title: string;
  category: string | null;
  main_url: string | null;
  main_source: string | null;
  media: string[];
  verdict: number | null;
  archive_day: string;
};
/** Pages de fiches au plus (30 par page) : le lien « plus anciennes » s'arrête au même plafond */
const MPAGE_MAX = 5000;

const pick = <T extends object>(obj: T, key: string | undefined, fallback: keyof T): keyof T =>
  key !== undefined && Object.hasOwn(obj, key) ? (key as keyof T) : fallback;

function href(p: Params, change: Partial<Params>) {
  const next: Params = { ...p, page: undefined, mpage: undefined, ...change };
  const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
  const s = qs.toString();
  return s ? `/archives?${s}` : "/archives";
}

/** Requête de recherche nettoyée : lettres, chiffres, espaces, guillemets et tirets seulement. */
const cleanQuery = (q: unknown) =>
  (typeof q === "string" ? q : "").replace(/[^\p{L}\p{N}\s"'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);

/** Lundi de la semaine d'une date, à l'heure de Dubaï, pour la chronologie. */
function weekOf(iso: string): { key: string; label: string } {
  const local = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Dubai" }));
  const day = (local.getDay() + 6) % 7;
  local.setDate(local.getDate() - day);
  const label = local.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  return { key: local.toDateString(), label: `Semaine du ${label}` };
}

export default async function Archives({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const sort = pick(SORTS, p.tri, "recent") as Sort;
  const period = pick(PERIODS, p.periode, "tout") as Period;
  const liked = p.avis === "interessant";
  const query = cleanQuery(p.q);
  const page = Math.max(1, Math.min(100, Number.parseInt(p.page ?? "1", 10) || 1));
  const supabase = db();
  const topics = await getTopics();
  const topic = p.sujet ? topics.find((t) => t.slug === p.sujet) ?? null : null;

  let q = supabase
    .from("clusters")
    .select((p.sujet ? `${CLUSTER_SELECT}, ft:cluster_topics!inner(topic_id)` : CLUSTER_SELECT) as typeof CLUSTER_SELECT)
    .gt("source_count", 0);
  const days = PERIODS[period];
  if (days) q = q.gte("first_at", new Date(Date.now() - days * 86400_000).toISOString());
  if (p.sujet) q = q.eq("ft.topic_id", topic?.id ?? -1);
  if (p.cat) q = q.eq("category", p.cat);
  q = liked ? q.eq("verdict", 1) : q.or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
  // Recherche en français (titre et résumé FR), en anglais (titre d'origine) et dans le texte complet des articles
  if (query) {
    // Texte complet : les news dont un article contient les mots (recherche faite en base)
    const { data: bodyIds } = await supabase.rpc("search_body_clusters", { p_query: query, p_limit: 1000 });
    const ids = ((bodyIds ?? []) as number[]).filter(Number.isInteger);
    q = q.or(
      [`search_fr.wfts(french).${query}`, `search_en.wfts(english).${query}`, ids.length ? `id.in.(${ids.join(",")})` : null]
        .filter(Boolean)
        .join(","),
    );
  }
  q = sort === "pertinence"
    ? q.order("relevance", { ascending: false, nullsFirst: false }).order("first_at", { ascending: false })
    : q.order("first_at", { ascending: false });

  const [{ data, error }, { data: categories }, milestones] = await Promise.all([
    q.order("id", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    topic ? getMilestones(topic.id, 3) : Promise.resolve(null),
  ]);
  const rows = (data ?? []) as unknown as Cluster[];
  const hasNext = rows.length > PAGE_SIZE;

  // Mémoire longue : à la fin des news gardées en entier, les fiches des news notables de plus de 30 jours
  const mpage = Math.max(1, Math.min(MPAGE_MAX, Number.parseInt(p.mpage ?? "1", 10) || 1));
  let memory: Memory[] = [];
  let memoryNext = false;
  let memoryError = false;
  if (!error && !hasNext && period !== "7j" && period !== "30j") {
    // Filtres, recherche dans les titres et exclusion des news encore en base faits en SQL (memory_search,
    // migration 0055), avant la pagination
    const mr = await supabase.rpc("memory_search", {
      p_query: query || null,
      p_category: p.cat || null,
      p_topic: p.sujet ? topic?.id ?? -1 : null,
      p_liked: liked,
      p_since: days ? new Date(Date.now() - days * 86400_000).toISOString() : null,
      p_sort: sort,
      p_limit: PAGE_SIZE + 1,
      p_offset: (mpage - 1) * PAGE_SIZE,
    });
    memoryError = !!mr.error;
    const got = (mr.error ? [] : (mr.data ?? [])) as Memory[];
    memoryNext = got.length > PAGE_SIZE && mpage < MPAGE_MAX;
    memory = got.slice(0, PAGE_SIZE);
  }
  // Tri récent : groupées par jour, avec le lien vers le jour complet ; tri par pertinence : une seule liste
  const memoryDays: { day: string | null; items: Memory[] }[] = [];
  for (const x of memory) {
    const key = sort === "recent" ? x.archive_day : null;
    const last = memoryDays[memoryDays.length - 1];
    if (last && last.day === key) last.items.push(x);
    else memoryDays.push({ day: key, items: [x] });
  }
  const list = rows.slice(0, PAGE_SIZE);
  const catName = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const tMap = topicMap(topics);

  // Chronologie : en tri récent, les news sont groupées par semaine de première apparition
  const groups: { key: string; label: string; items: Cluster[] }[] = [];
  for (const c of list) {
    const w = sort === "recent" ? weekOf(c.published_at ?? c.first_seen_at) : { key: "all", label: "" };
    const last = groups[groups.length - 1];
    if (last && last.key === w.key) last.items.push(c);
    else groups.push({ ...w, items: [c] });
  }

  const title = liked ? "Mes intéressants" : topic ? topic.name : "Archives";
  const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
  const exits = [
    query && { label: "Effacer la recherche", href: href(p, { q: undefined }) },
    period !== "tout" && { label: "Toute l'archive", href: href(p, { periode: undefined }) },
    p.cat && { label: "Tous les thèmes", href: href(p, { cat: undefined }) },
    p.sujet && { label: "Tous les sujets", href: href(p, { sujet: undefined }) },
  ].filter(Boolean) as { label: string; href: string }[];

  return (
    <FilTransition>
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-accent">
              {liked ? <IconInteresting size={16} /> : topic ? <IconFollow size={16} /> : <IconArchive size={16} />}
              {liked ? "Gardés pour toujours" : topic ? "Chronologie du sujet" : "30 jours complets (texte des articles : 7 jours), puis mémoire longue"}
            </p>
            <h1 className="m-0 font-serif text-4xl font-bold">{title}</h1>
            {topic && (
              <Link href={`/fil?sujet=${encodeURIComponent(topic.slug)}`} className={`w-fit text-sm ${link}`}>
                Revenir aux dernières 72 h du sujet
              </Link>
            )}
            {!topic && !liked && (
              <Link href="/bilans" className={`w-fit text-sm ${link}`}>
                Lire les bilans de la semaine
              </Link>
            )}
          </div>

          {topic && milestones && (
            <section aria-labelledby="h-dates" className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="h-dates" className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-muted">
                  <IconMilestone size={16} className="text-accent" />
                  Dates clés
                </h2>
                <Link href={`/frise?sujet=${encodeURIComponent(topic.slug)}`} className={`text-sm ${link}`}>
                  {milestones.rows.length ? "Toute la frise du sujet" : "Ajouter une date clé"}
                </Link>
              </div>
              {milestones.rows.length === 0 ? (
                <p className="m-0 text-sm text-muted">Aucune pour l&apos;instant. Le bouton « Date clé » d&apos;une news l&apos;ajoute ici.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
                  {milestones.rows.map((m) => (
                    <li key={m.id} className="flex gap-3">
                      <time dateTime={m.event_date} className="w-24 shrink-0 text-accent">{formatDay(m.event_date, { day: "numeric", month: "short", year: "numeric" })}</time>
                      <span className="min-w-0 text-fg">{m.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <form action="/archives" role="search" className="flex gap-2">
            {Object.entries({ sujet: p.sujet, cat: p.cat, tri: p.tri, periode: p.periode, avis: p.avis })
              .filter(([, v]) => v)
              .map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <label className="relative flex min-w-0 flex-1 items-center">
              <span className="sr-only">Rechercher dans les archives</span>
              <IconSearch size={18} className="pointer-events-none absolute left-3 text-subtle" />
              <input
                type="search"
                name="q"
                defaultValue={query}
                placeholder="Rechercher : Gemini, quotas, robot humanoïde…"
                className="min-h-11 w-full rounded-lg border border-line-strong bg-card pl-10 pr-3 text-base text-fg placeholder:text-subtle focus:border-accent"
              />
            </label>
            <button className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-fg">Chercher</button>
          </form>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-muted">
            {topics.length > 0 && !liked && (
              <FilterSelect
                label="Sujet"
                value={p.sujet ?? ""}
                options={[{ value: "", label: "Tous", href: href(p, { sujet: undefined }) }, ...topics.map((t) => ({ value: t.slug, label: t.name, href: href(p, { sujet: t.slug }) }))]}
              />
            )}
            <FilterSelect
              label="Thème"
              value={p.cat ?? ""}
              options={[{ value: "", label: "Tous", href: href(p, { cat: undefined }) }, ...(categories ?? []).map((c) => ({ value: c.slug, label: c.name, href: href(p, { cat: c.slug }) }))]}
            />
            <FilterSelect label="Tri" value={sort} options={(Object.keys(SORTS) as Sort[]).map((s) => ({ value: s, label: SORTS[s], href: href(p, { tri: s }) }))} />
            <FilterSelect
              label="Période"
              value={period}
              options={(Object.keys(PERIODS) as Period[]).map((d) => ({ value: d, label: PERIOD_LABELS[d], href: href(p, { periode: d === "tout" ? undefined : d }) }))}
            />
          </div>
          {query && <p className="m-0 text-sm text-muted">Résultats pour « {query} »</p>}
          {sort === "pertinence" && (
            <p className="m-0 text-xs text-subtle">Le tri s&apos;applique à chaque liste : d&apos;abord les news gardées en entier, puis les fiches de mémoire longue.</p>
          )}
        </header>

        <FilResults>
          {error && (
            <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
              <IconError size={18} className="text-rose-300" />
              Les archives n&apos;ont pas pu être chargées.{" "}
              <Link href={href(p, {})} className="font-semibold underline underline-offset-4">Réessayer</Link>
            </div>
          )}
          {memoryError && (
            <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
              <IconError size={18} className="text-rose-300" />
              Les fiches de mémoire longue (plus de 30 jours) n&apos;ont pas pu être chargées.{" "}
              <Link href={href(p, { page: p.page, mpage: p.mpage })} className="font-semibold underline underline-offset-4">Réessayer</Link>
            </div>
          )}
          {list.length === 0 && memory.length === 0 && !error && !memoryError && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
              <IconEmpty size={24} className="text-subtle" />
              <p className="m-0">
                {liked && !query ? "Aucune news marquée « Plus comme ça » pour l'instant." : "Aucune news ne correspond."}
              </p>
              {exits.length > 0 && (
                <p className="m-0 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
                  {exits.map((x) => <FilLink key={x.label} href={x.href} className={link}>{x.label}</FilLink>)}
                </p>
              )}
            </div>
          )}
          {groups.map((g) => (
            <section key={g.key} aria-label={g.label || undefined}>
              {g.label && (
                <h2 className="m-0 mt-6 border-b border-line-strong pb-2 text-sm font-semibold uppercase tracking-widest text-muted first:mt-0">
                  {g.label} <span className="font-normal normal-case tracking-normal text-subtle">· {g.items.length}{hasNext && g === groups[groups.length - 1] ? "+" : ""} news</span>
                </h2>
              )}
              {g.items.map((c) => (
                <NewsCard key={c.id} c={c} categoryName={c.category ? catName.get(c.category) : undefined} topics={tMap} />
              ))}
            </section>
          ))}
          {memoryDays.length > 0 && (
            <section aria-labelledby="h-memoire" className="mt-8 flex flex-col gap-3">
              <div className="flex flex-col gap-1 border-b border-line-strong pb-2">
                <h2 id="h-memoire" className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-muted">
                  <IconArchive size={16} className="text-accent" />
                  Plus de 30 jours : mémoire longue
                </h2>
                <p className="m-0 text-sm text-subtle">
                  Fiches des news notables (titre, thème, médias, lien). Le jour complet, avec les résumés, se relit dans l&apos;archive froide.
                </p>
              </div>
              {memoryDays.map((g) => (
                <section key={g.day ?? "pertinence"} aria-label={g.day ? formatDay(g.day) : "Fiches par pertinence"} className="flex flex-col">
                  {g.day && (
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pt-3">
                      <h3 className="m-0 text-sm font-semibold text-fg">{formatDay(g.day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
                      <Link href={`/archives/jour/${g.day}`} className={`text-sm ${link}`}>Ouvrir le jour complet</Link>
                    </div>
                  )}
                  <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
                    {g.items.map((x) => {
                      const url = safeHref(x.main_url);
                      const media = [x.main_source, ...x.media.filter((n) => n !== x.main_source)].filter(Boolean).slice(0, 4) as string[];
                      return (
                        <li key={x.cluster_id} className="flex flex-col gap-1 py-2.5">
                          <p className="m-0 font-serif text-base/6 font-semibold text-fg">
                            {url ? (
                              <a href={url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                                {x.title}
                                <IconExternal size={13} className="ml-1.5 inline align-baseline text-subtle" />
                              </a>
                            ) : (
                              x.title
                            )}
                          </p>
                          <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-subtle">
                            {g.day ? (
                              <time dateTime={x.first_at}>{formatDay(x.archive_day, { day: "numeric", month: "short", year: "numeric" })}</time>
                            ) : (
                              <Link href={`/archives/jour/${x.archive_day}`} className="underline decoration-line-strong underline-offset-4 hover:text-fg" title="Ouvrir le jour complet">
                                <time dateTime={x.first_at}>{formatDay(x.archive_day, { day: "numeric", month: "short", year: "numeric" })}</time>
                              </Link>
                            )}
                            {x.category && (
                              <span className="inline-flex items-center gap-1">
                                <CategoryIcon slug={x.category} size={13} />
                                {catName.get(x.category) ?? x.category}
                              </span>
                            )}
                            {media.length > 0 && <span>{media.join(" · ")}{x.media.length + (x.main_source && !x.media.includes(x.main_source) ? 1 : 0) > media.length ? " …" : ""}</span>}
                            {x.verdict === 1 && (
                              <span className="inline-flex items-center gap-1 text-accent">
                                <IconInteresting size={13} />
                                Intéressant
                              </span>
                            )}
                            <span>Fiche de mémoire longue</span>
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </section>
          )}
          {/* Hors de la section : une page de fiches vide (lien ancien, filtre changé) garde de quoi revenir */}
          {!memoryError && mpage > 1 && memory.length === 0 && (
            <p className="m-0 mt-6 text-sm text-muted">
              Plus de fiches de mémoire longue à cette page.{" "}
              <FilLink href={href(p, { page: p.page, mpage: undefined })} className={link}>Revenir aux premières fiches</FilLink>
            </p>
          )}
          {(mpage > 1 || memoryNext) && (
            <nav className="mt-2 flex justify-between text-sm" aria-label="Pages de la mémoire longue">
              {mpage > 1 ? (
                <FilLink href={href(p, { page: p.page, mpage: String(mpage - 1) })} className="inline-flex min-h-10 items-center gap-2 text-muted hover:text-fg">
                  <IconPrev />
                  {sort === "pertinence" ? "Page précédente" : "Fiches plus récentes"}
                </FilLink>
              ) : (
                <span />
              )}
              {memoryNext && (
                <FilLink href={href(p, { page: p.page, mpage: String(mpage + 1) })} className="inline-flex min-h-10 items-center gap-2 text-muted hover:text-fg">
                  {sort === "pertinence" ? "Page suivante" : "Fiches plus anciennes"}
                  <IconNext />
                </FilLink>
              )}
            </nav>
          )}
          {(page > 1 || hasNext) && (
            <nav className="mt-6 flex justify-between text-sm" aria-label="Pages">
              {page > 1 ? <FilLink href={href(p, { page: String(page - 1) })} className="inline-flex min-h-10 items-center gap-2 text-muted hover:text-fg"><IconPrev />Plus récentes</FilLink> : <span />}
              {hasNext && <FilLink href={href(p, { page: String(page + 1) })} className="inline-flex min-h-10 items-center gap-2 text-muted hover:text-fg">Plus anciennes<IconNext /></FilLink>}
            </nav>
          )}
        </FilResults>
      </div>
    </FilTransition>
  );
}
