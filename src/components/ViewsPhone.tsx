import { shownSummary } from "@/lib/readlang";
import { getReadLang } from "@/lib/readlang-server";
/**
 * Vues du lot 7 : téléphone et objets (galerie 3). Formats pensés pour le téléphone (pouce, widget, stories,
 * notification) et objets visuels (étagère, éprouvettes, météo, bourse, feux). Composants serveur ;
 * seuls les résumés et les sujets suivis sont lus en plus des news classées de la période.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { IconCloud, IconCloudSun, IconNext, IconPrev, IconRain, IconStorm, IconSun, IconTrendDown, IconTrendUp } from "@/components/Icons";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { at, dossiersOf, dur, t, title } from "@/components/ViewsTime";
import { WIDE_ACTORS, wordIndex } from "@/components/ViewsLinks";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, topByAffair, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const frame = "overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]";
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const forMe = (r: ViewRow) => (r.relevance ?? 0) >= 58 || r.verdict === 1;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Non classé";
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;

/** Résumés et versions longues des seules news affichées */
async function textsOf(supabase: ViewProps["supabase"], ids: number[]) {
  // Résumé dans la langue de lecture du menu ; la version longue n'existe qu'en français
  const mode = await getReadLang();
  const out = new Map<number, { summary: string | null; long: string | null }>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr, summary_en, long_fr").in("id", part);
    if (error) return { texts: out, error: true };
    for (const c of (data ?? []) as { id: number; summary_fr: string | null; summary_en: string | null; long_fr: string | null }[]) out.set(c.id, { summary: shownSummary(c, mode), long: c.long_fr?.trim() || null });
  }
  return { texts: out, error: false };
}

// 1. Index au pouce : tous les mots des titres de A à Z, avec un rail de lettres à portée de pouce
export function IndexPouceView({ rows, scope, base }: ViewProps) {
  const { index } = wordIndex(rows);
  const words = [...index.keys()].sort((a, b) => a.localeCompare(b, "fr"));
  if (!words.length) return <Empty>Aucun mot à indexer {scope}.</Empty>;
  const letterOf = (w: string) => w.normalize("NFD").charAt(0).toUpperCase();
  const letters = [...new Set(words.map(letterOf))];
  return (
    <div className="grid grid-cols-[1fr_36px] gap-x-3 gap-y-6">
      <p className="col-span-2 m-0 text-sm text-muted">Les mots de 5 lettres ou plus des {plural(rows.length, "titre")} {scope}, de A à Z (sans les mots-outils ni les noms d&apos;acteurs). Le rail de lettres, à droite, reste à portée du pouce.</p>
      <nav aria-label="Lettres" className="sticky top-4 col-start-2 row-span-[200] row-start-2 flex max-h-[calc(100dvh-2rem)] flex-col self-start overflow-y-auto rounded-full border border-line bg-bg/90 py-1">
        {letters.map((l) => (
          <a key={l} href={`#pouce-${l}`} className="flex min-h-8 w-9 shrink-0 items-center justify-center text-xs font-semibold text-muted hover:text-accent">
            {l}
          </a>
        ))}
      </nav>
      {letters.map((l) => (
        <section key={l} id={`pouce-${l}`} className="col-start-1 flex scroll-mt-20 flex-col">
          <TierTitle>{l}</TierTitle>
          <dl className="m-0 flex flex-col">
            {words
              .filter((w) => letterOf(w) === l)
              .map((w) => {
                const rs = [...index.get(w)!].sort(byImportance);
                return (
                  <div key={w} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0">
                    <dt className="font-semibold text-fg">
                      {w} <span className="text-xs font-normal text-subtle">{plural(rs.length, "titre")}</span>
                    </dt>
                    {rs.slice(0, 3).map((r) => (
                      <dd key={r.id} className="m-0">
                        <Link href={loupe(base, r.id)} className="block py-0.5 text-sm text-muted hover:text-fg">
                          {title(r)}
                        </Link>
                      </dd>
                    ))}
                    {rs.length > 3 && <dd className="m-0 text-xs text-subtle">et {plural(rs.length - 3, "autre")}</dd>}
                  </div>
                );
              })}
          </dl>
        </section>
      ))}
    </div>
  );
}

// 2. Bandeau de contexte : pendant une longue lecture, un bandeau collant rappelle ce qu'on lit
export async function BandeauContexteView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  // Les 40 news les plus importantes, plus celle demandée par lien si elle est dans la période
  const asked = rows.find((r) => String(r.id) === params.news);
  const top = [...rows].sort(byImportance).slice(0, 40);
  if (asked && !top.includes(asked)) top.unshift(asked);
  const { texts, error } = await textsOf(supabase, top.map((r) => r.id));
  const readable = top.filter((r) => texts.get(r.id)?.long || texts.get(r.id)?.summary);
  if (error) return <Empty>Les textes n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  if (!readable.length) return <Empty>Aucun texte à lire parmi les 40 news les plus importantes {scope}.</Empty>;
  const r = readable.find((x) => x.id === asked?.id) ?? readable.find((x) => texts.get(x.id)?.long) ?? readable[0];
  const text = texts.get(r.id)!;
  const body = text.long || text.summary || "";
  const choices = readable.slice(0, 8).includes(r) ? readable.slice(0, 8) : [r, ...readable.slice(0, 7)];
  const minutes = Math.max(1, Math.round(body.split(/\s+/).length / 230));
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Texte à lire" className="flex flex-wrap gap-1.5">
        {choices.map((x) => (
          <Link key={x.id} href={viewHref(base, "bandeau-contexte", { news: x.id })} aria-current={x.id === r.id ? "true" : undefined} className={`${chip(x.id === r.id)} max-w-[260px]`}>
            <span className="truncate">{title(x)}</span>
          </Link>
        ))}
      </nav>
      <article className="flex flex-col gap-4">
        <header className="sticky top-0 z-10 -mx-4 flex items-center gap-3 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur md:mx-0 md:rounded-lg md:border">
          <Dot slug={r.category} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{title(r)}</span>
          <span className="shrink-0 text-xs text-subtle">
            {themeName(cats, r.category)} · {minutes} min
          </span>
        </header>
        <h2 className="m-0 font-serif text-3xl/9 font-bold">{title(r)}</h2>
        <p className="m-0 flex flex-wrap items-center gap-3 text-sm text-subtle">
          <MagnitudeBadge m={r.m} />
          <span>{at(r.first_at)}</span>
          <span>{plural(r.editors, "rédaction")}</span>
        </p>
        {body.split(/\n{2,}/).map((para, i) => (
          <p key={i} className="m-0 max-w-[68ch] font-serif text-lg/8 text-body">
            {para}
          </p>
        ))}
        {!text.long && <p className="m-0 text-sm text-subtle">Pas de version longue pour cette news : c&apos;est son résumé.</p>}
        <Link href={loupe(base, r.id)} className="text-sm text-accent underline decoration-accent/40 underline-offset-4">
          Ouvrir la news et ses sources
        </Link>
      </article>
    </div>
  );
}

// 3. Titre sous pression : vérifier le contenu d'une news en restant dans la liste
export async function SousPressionView({ supabase, rows, scope, base }: ViewProps) {
  const list = [...rows].sort(byImportance).slice(0, 30);
  if (!list.length) return <Empty>Aucune news {scope}.</Empty>;
  const { texts, error } = await textsOf(supabase, list.map((r) => r.id));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les {list.length} news les plus importantes {scope}. Touche un titre pour déplier son résumé sans quitter ta place dans la liste.{error && " Une partie des résumés n'a pas pu être lue."}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.map((r) => {
          const loaded = texts.has(r.id);
          const summary = texts.get(r.id)?.summary;
          return (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-baseline gap-2 py-2 text-body hover:text-fg [&::-webkit-details-marker]:hidden">
                  <Dot slug={r.category} />
                  <span className="min-w-0 flex-1">{title(r)}</span>
                  <span className="shrink-0 text-xs text-subtle group-open:hidden">déplier</span>
                  <span className="hidden shrink-0 text-xs text-subtle group-open:inline">replier</span>
                </summary>
                <div className="flex flex-col gap-2 pb-3 pl-4">
                  <p className="m-0 text-sm text-muted">{summary ?? (loaded ? "Pas encore de résumé pour cette news." : "Résumé indisponible pour l'instant.")}</p>
                  <Link href={loupe(base, r.id)} className="text-xs text-accent underline decoration-accent/40 underline-offset-4">
                    Ouvrir la news
                  </Link>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 4. Widget écran verrouillé : ce qu'un widget de téléphone montrerait
export function WidgetView({ rows, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance);
  if (!top.length) return <Empty>Aucune news {scope}.</Empty>;
  const maj = rows.filter((r) => r.m === "majeure").length;
  const mine = rows.filter(forMe).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Trois formats de widget pour l&apos;écran verrouillé, calculés {scope}. Toucher un titre ouvre la news.</p>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex w-36 flex-col gap-1 rounded-3xl border border-line-strong bg-[#171b22] p-4">
          <span className="text-[11px] uppercase tracking-wide text-subtle">Pulse</span>
          <span className="font-serif text-4xl font-bold tabular-nums text-accent">{maj}</span>
          <span className="text-xs text-muted">{maj > 1 ? "majeures" : "majeure"}</span>
          <span className="text-xs text-subtle">{mine} pour toi</span>
        </div>
        <div className="flex w-full max-w-sm flex-col gap-2 rounded-3xl border border-line-strong bg-[#171b22] p-4">
          <span className="text-[11px] uppercase tracking-wide text-subtle">À la une</span>
          <Link href={loupe(base, top[0].id)} className="font-serif text-lg/6 font-semibold text-fg hover:text-accent">
            {title(top[0])}
          </Link>
          <span className="text-xs text-subtle">
            {plural(top[0].editors, "rédaction")} · {at(top[0].first_at)}
          </span>
        </div>
        <div className="flex w-full max-w-sm flex-col gap-1 rounded-3xl border border-line-strong bg-[#171b22] p-4">
          <span className="text-[11px] uppercase tracking-wide text-subtle">À retenir</span>
          {top.slice(0, 3).map((r, i) => (
            <Link key={r.id} href={loupe(base, r.id)} className="flex items-baseline gap-2 py-1 text-sm text-body hover:text-fg">
              <span className="w-3 shrink-0 tabular-nums text-subtle">{i + 1}</span>
              <span className="line-clamp-2 min-w-0">{title(r)}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

// 5. Stories par dossier : rattraper une affaire en quelques tapotements
export function StoriesView({ rows, dossiers, cats, scope, params, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .filter((d) => d.items.length >= 2)
    .sort((a, b) => b.last - a.last);
  if (!ds.length) return <Empty>Aucun dossier de plusieurs news {scope}.</Empty>;
  const d = ds.find((x) => String(x.id) === params.dossier) ?? ds[0];
  const i = Math.max(0, d.items.findIndex((r) => String(r.id) === params.news));
  const r = d.items[i];
  const go = (k: number) => viewHref(base, "stories", { dossier: d.id, news: d.items[k].id });
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Dossiers" className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2">
        {(ds.slice(0, 20).includes(d) ? ds.slice(0, 20) : [d, ...ds.slice(0, 19)]).map((x) => (
          <Link key={x.id} href={viewHref(base, "stories", { dossier: x.id })} aria-current={x.id === d.id ? "true" : undefined} className="flex w-16 shrink-0 flex-col items-center gap-1">
            <span className={`flex size-14 items-center justify-center rounded-full border-2 p-0.5 ${x.id === d.id ? "border-accent" : "border-line-strong"}`}>
              <span className="flex size-full items-center justify-center rounded-full font-serif text-lg font-bold text-fg" style={{ background: `${x.category ? colorOf(x.category) : "#8a8f98"}33` }}>
                {x.items.length}
              </span>
            </span>
            <span className="w-full truncate text-center text-[11px] text-muted">{x.name}</span>
          </Link>
        ))}
      </nav>
      <article className={`${frame} mx-auto flex w-full max-w-sm flex-col gap-4 p-5`} style={{ minHeight: 420 }}>
        <div className="h-0.5 w-full rounded-full bg-line-strong" aria-hidden="true">
          <div className="h-full rounded-full bg-accent" style={{ width: `${((i + 1) / d.items.length) * 100}%` }} />
        </div>
        <p className="m-0 text-xs text-subtle">
          {d.name} · épisode {i + 1} sur {d.items.length}
        </p>
        <h2 className="m-0 font-serif text-2xl/8 font-bold">
          <Link href={loupe(base, r.id)} className="text-fg hover:text-accent">
            {title(r)}
          </Link>
        </h2>
        <p className="m-0 flex flex-wrap items-center gap-3 text-sm text-subtle">
          <MagnitudeBadge m={r.m} />
          <span>{at(r.first_at)}</span>
          <span>{themeName(cats, r.category)}</span>
        </p>
        {i > 0 && <p className="m-0 text-sm text-muted">{dur(t(r) - t(d.items[i - 1]))} après l&apos;épisode précédent.</p>}
        <nav aria-label="Épisodes" className="mt-auto flex justify-between gap-3">
          {i > 0 ? (
            <Link href={go(i - 1)} className={chip(false)} rel="prev">
              <IconPrev /> Précédent
            </Link>
          ) : (
            <span />
          )}
          {i < d.items.length - 1 ? (
            <Link href={go(i + 1)} className={chip(true)} rel="next">
              Suivant <IconNext />
            </Link>
          ) : (
            <span className="self-center text-sm text-subtle">Dernier épisode</span>
          )}
        </nav>
      </article>
    </div>
  );
}

// 6. Liste à une main : de grandes cibles, les avis sous le pouce, le tri en bas de l'écran
const ONE_HAND = [
  { key: "moi", name: "Pour moi" },
  { key: "maj", name: "Importantes" },
  { key: "new", name: "Récentes" },
] as const;
export function UneMainView({ rows, scope, params, base }: ViewProps) {
  const sort = ONE_HAND.find((s) => s.key === params.tri) ?? ONE_HAND[0];
  const list = [...rows]
    .sort(sort.key === "moi" ? (a, b) => Number(forMe(b)) - Number(forMe(a)) || (b.relevance ?? -1) - (a.relevance ?? -1) || byPriority(a, b) : sort.key === "maj" ? byImportance : (a, b) => t(b) - t(a))
    .slice(0, 30);
  if (!list.length) return <Empty>Aucune news {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-4 pb-28">
      <p className="m-0 text-sm text-muted">Pensée pour le métro : de grandes cartes, les avis à droite sous le pouce, le tri fixé en bas de l&apos;écran. {plural(list.length, "news")} {scope}.</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {list.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-4">
            <Link href={loupe(base, r.id)} className="text-lg/6 font-semibold text-fg hover:text-accent">
              {title(r)}
            </Link>
            <span className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-subtle">
                {at(r.first_at)} · {plural(r.editors, "rédaction")}
              </span>
              <FeedbackButtons clusterId={r.id} verdict={r.verdict} />
            </span>
          </li>
        ))}
      </ul>
      <nav aria-label="Tri" className="fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-20 mx-auto flex w-fit gap-1 rounded-full border border-line-strong bg-bg/95 p-1 backdrop-blur">
        {ONE_HAND.map((s) => (
          <Link key={s.key} href={viewHref(base, "une-main", { tri: s.key })} aria-current={s.key === sort.key ? "true" : undefined} className={`flex min-h-11 items-center rounded-full px-4 text-sm ${s.key === sort.key ? "bg-accent-soft font-semibold text-accent-fg" : "text-muted"}`}>
            {s.name}
          </Link>
        ))}
      </nav>
    </div>
  );
}

// 7. Bandeau défilant : les titres du moment qui défilent en haut de la page
export function DefilantView({ rows, scope, base }: ViewProps) {
  // Une ligne par affaire (les épisodes d'un même dossier se replient sous le plus important)
  const top = topByAffair(rows, 12, byImportance).map((x) => x.r);
  if (!top.length) return <Empty>Aucune news {scope}.</Empty>;
  const inner = (r: ViewRow) => (
    <>
      <Dot slug={r.category} />
      {r.m === "majeure" && <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">Majeure</span>}
      {title(r)}
    </>
  );
  return (
    <div className="flex flex-col gap-6">
      <style>{`@keyframes pv-defile{from{transform:translateX(0)}to{transform:translateX(-50%)}}.pv-defile{animation:pv-defile 90s linear infinite}.pv-defile:hover,.pv-defile:focus-within,#pv-pause:checked~div .pv-defile{animation:none;flex-wrap:wrap;width:auto}.pv-defile:focus-within .pv-copie,#pv-pause:checked~div .pv-copie{display:none}@media (prefers-reduced-motion:reduce){.pv-defile{animation:none;flex-wrap:wrap;width:auto}.pv-copie{display:none}}`}</style>
      <p className="m-0 text-sm text-muted">Les {top.length} titres les plus importants {scope} défilent en continu, comme un bandeau qu&apos;on pourrait placer en haut des pages. Le survol, le clavier ou le bouton Pause l&apos;arrêtent et l&apos;affichent en liste ; il est figé si ton système demande moins d&apos;animations.</p>
      <input type="checkbox" id="pv-pause" className="peer sr-only" />
      <label htmlFor="pv-pause" className={`${chip(false)} w-fit cursor-pointer peer-checked:border-accent/50 peer-checked:text-accent-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent`}>
        Pause / Reprendre
      </label>
      <div className={`${frame} py-3`}>
        <div className="pv-defile flex w-max gap-y-2">
          {top.map((r) => (
            <Link key={r.id} href={loupe(base, r.id)} className="flex shrink-0 items-center gap-2 px-6 text-sm text-body hover:text-accent">
              {inner(r)}
            </Link>
          ))}
          <span className="pv-copie flex" aria-hidden="true">
            {top.map((r) => (
              <span key={r.id} className="flex shrink-0 items-center gap-2 px-6 text-sm text-body">
                {inner(r)}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

// 8. Notification du matin : ce que dirait la notification à ton réveil
export function NotificationView({ rows, scope, base }: ViewProps) {
  const now = Date.now();
  const win = Math.min(periodHours(base), 12);
  const night = rows.filter((r) => now - t(r) >= 0 && now - t(r) <= win * H);
  const maj = night.filter((r) => r.m === "majeure").sort(byImportance);
  const mine = night.filter((r) => forMe(r) && r.m !== "majeure").sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0));
  if (!night.length) return <Empty>Rien de neuf sur {win === 1 ? "la dernière heure" : `les ${win} dernières heures`}.</Empty>;
  const head = maj[0] ?? mine[0] ?? [...night].sort(byImportance)[0];
  const mineAll = night.filter(forMe).length;
  const line = maj.length ? `${plural(maj.length, "majeure")}${mine.length ? ` et ${mine.length} autre${mine.length > 1 ? "s" : ""} pour toi` : ""}` : `${plural(night.length, "news")}, dont ${mineAll} pour toi`;
  const detail = [...maj, ...mine].length ? [...maj, ...mine] : [head];
  const span = win === 1 ? "la dernière heure" : `les ${win} dernières heures`;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">La notification qu&apos;on t&apos;enverrait à l&apos;instant, sur {span}{base.theme ? ` (${scope.split(" en ").slice(1).join(" en ")})` : ""}, en version courte et en version détaillée.</p>
      <div className="flex max-w-md flex-col gap-3">
        <div className="flex gap-3 rounded-2xl border border-line-strong bg-[#171b22]/90 p-3 backdrop-blur">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft font-serif font-bold text-accent">P</span>
          <span className="flex min-w-0 flex-col">
            <span className="flex justify-between gap-2 text-xs text-subtle">
              <span className="font-semibold text-muted">Pulse Vision</span>
              <span>maintenant</span>
            </span>
            <span className="text-sm font-semibold text-fg">{line}</span>
            <span className="truncate text-sm text-body">{title(head)}</span>
          </span>
        </div>
        <div className="flex gap-3 rounded-2xl border border-line-strong bg-[#171b22]/90 p-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft font-serif font-bold text-accent">P</span>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-semibold text-fg">{line}</span>
            {detail.slice(0, 4).map((r) => (
              <Link key={r.id} href={loupe(base, r.id)} className="text-sm text-body hover:text-accent">
                {title(r)}
              </Link>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

// 9. Étagère des dossiers : un livre par dossier, épais de ses news, haut de son poids
export function EtagereView({ rows, dossiers, cats, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .map((d) => ({ ...d, heft: d.items.reduce((s, i) => s + i.heft, 0) }))
    .sort((a, b) => b.heft - a.heft)
    .slice(0, 40);
  if (!ds.length) return <Empty>Aucun dossier {scope}.</Empty>;
  const maxHeft = Math.max(...ds.map((d) => d.heft), 1e-9);
  const books = ds.filter((d) => d.items.length >= 4).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Jusqu&apos;à 40 dossiers parmi les plus lourds {scope}, rangés en livres : l&apos;épaisseur suit le nombre de news (plafonnée à 12), la hauteur le poids cumulé sans fraîcheur. {books} font un vrai livre (4 news ou plus), les autres une brochure.
      </p>
      <ul className={`${frame} m-0 flex list-none flex-wrap items-end gap-x-1 gap-y-6 p-4 [background-image:linear-gradient(to_top,#2a2f38_3px,transparent_3px)] [background-size:100%_216px]`}>
        {ds.map((d) => (
          <li key={d.id}>
            <Link
              href={viewHref(base, "loupe", { dossier: d.id })}
              className="flex items-end justify-center overflow-hidden rounded-t-sm border border-black/30 px-0.5 pb-2 hover:brightness-125"
              style={{ width: 18 + Math.min(d.items.length, 12) * 4, height: 90 + (d.heft / maxHeft) * 110, background: `${d.category ? colorOf(d.category) : "#8a8f98"}55` }}
              aria-label={`${d.name} : ${plural(d.items.length, "news")}, poids ${Math.round((d.heft / maxHeft) * 100)} sur 100, ${themeName(cats, d.category)}`}
            >
              <span className="max-h-full overflow-hidden text-[10.5px] font-semibold text-fg [writing-mode:vertical-rl] rotate-180" aria-hidden="true">
                {short(d.name, 34)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 10. Éprouvettes par thème : quel thème déborde ?
export function EprouvettesView({ rows, cats, scope, base }: ViewProps) {
  const known = new Set(cats.map((c) => c.slug));
  const groups = [...cats.map((c) => ({ slug: c.slug, name: c.name, test: (r: ViewRow) => r.category === c.slug })), { slug: "autre", name: "Non classé", test: (r: ViewRow) => !r.category || !known.has(r.category) }];
  const tubes = groups.filter((g) => g.slug !== "autre" || rows.some(g.test)).map((c) => {
    const items = rows.filter(c.test);
    return { ...c, n: items.length, maj: items.filter((r) => r.m === "majeure").length, top: [...items].sort(byImportance)[0] };
  });
  const total = tubes.reduce((s, x) => s + x.n, 0);
  if (!total) return <Empty>Aucune news {scope}.</Empty>;
  const max = Math.max(...tubes.map((x) => x.n));
  const fair = total / tubes.length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Une éprouvette par thème {scope}, remplie selon son nombre de news ; le fond ambre compte les majeures. Elle déborde à partir de {Math.floor(fair * 1.5) + 1} news, soit plus d&apos;une fois et demie la part égale.</p>
      <ul className="m-0 grid list-none grid-cols-3 gap-4 p-0 md:grid-cols-6">
        {tubes.map((x) => {
          const over = x.n > fair * 1.5;
          return (
            <li key={x.slug} className="flex flex-col items-center gap-2 text-center">
              <span className={`relative flex h-48 w-12 flex-col justify-end overflow-hidden rounded-b-full border-2 border-t-0 ${over ? "border-accent" : "border-line-strong"}`} aria-hidden="true">
                <span className="flex w-full flex-col justify-end" style={{ height: `${max ? (x.n / max) * 92 : 0}%`, background: `${colorOf(x.slug)}66` }}>
                  <span className="block w-full bg-accent/70" style={{ height: x.n ? `${(x.maj / x.n) * 100}%` : 0 }} />
                </span>
              </span>
              <span className="text-sm font-semibold tabular-nums text-fg">
                {x.n}
                {over && <span className="ml-1 text-xs font-normal text-accent">déborde</span>}
              </span>
              <span className="text-[11px] text-subtle" aria-hidden="true">
                {plural(x.maj, "majeure")}
              </span>
              <span className="text-xs text-muted">{x.name}</span>
              <span className="sr-only">
                {plural(x.n, "news")} dont {plural(x.maj, "majeure")}
                {over ? ", déborde" : ""}
              </span>
              {x.top && (
                <Link href={loupe(base, x.top.id)} className="line-clamp-3 text-[11px] text-subtle hover:text-fg">
                  {title(x.top)}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 11. Météo de l'IA : quel temps fait-il sur chaque thème ?
export function MeteoView({ rows, cats, scope, base }: ViewProps) {
  const total = rows.length;
  if (!total) return <Empty>Aucune news {scope}.</Empty>;
  const known = new Set(cats.map((c) => c.slug));
  const groups = [...cats.map((c) => ({ slug: c.slug, name: c.name, test: (r: ViewRow) => r.category === c.slug })), { slug: "autre", name: "Non classé", test: (r: ViewRow) => !r.category || !known.has(r.category) }].filter((g) => g.slug !== "autre" || rows.some(g.test));
  const fair = total / Math.max(groups.length, 1);
  const list = groups.map((c) => {
    const items = rows.filter(c.test);
    const maj = items.filter((r) => r.m === "majeure").length;
    const notable = items.filter((r) => r.m === "notable").length;
    // Orage : au moins deux majeures ; pluie : une majeure ; nuageux : beaucoup de news sans majeure ; éclaircies : quelques notables ; soleil : calme
    const w = maj >= 2 ? "orage" : maj === 1 ? "pluie" : items.length > fair * 1.2 ? "nuageux" : notable ? "eclaircies" : "calme";
    return { ...c, items, maj, notable, w, top: [...items].sort(byImportance)[0] };
  });
  const LABEL: Record<string, [string, (p: { size?: number; className?: string }) => React.ReactNode]> = {
    orage: ["Orageux", IconStorm],
    pluie: ["Averse", IconRain],
    nuageux: ["Chargé", IconCloud],
    eclaircies: ["Éclaircies", IconCloudSun],
    calme: ["Calme", IconSun],
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Le temps qu&apos;il fait sur chaque thème {scope} : orageux à partir de deux majeures, averse pour une majeure, chargé quand le volume dépasse 120 % de la moyenne sans majeure, éclaircies avec des notables, calme sinon.</p>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((x) => {
          const [label, Icon] = LABEL[x.w];
          return (
            <li key={x.slug} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4">
              <span className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-sm text-body">
                  <Dot slug={x.slug} />
                  {x.name}
                </span>
                <span className={x.w === "orage" || x.w === "pluie" ? "text-accent" : "text-muted"}>
                  <Icon size={28} />
                </span>
              </span>
              <span className="font-serif text-xl font-semibold text-fg">{label}</span>
              <span className="text-xs text-subtle">
                {plural(x.items.length, "news")} · {plural(x.maj, "majeure")} · {plural(x.notable, "notable")}
              </span>
              {x.top && (
                <Link href={loupe(base, x.top.id)} className="text-sm text-muted hover:text-fg">
                  {title(x.top)}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 12. Bourse des sujets : quels acteurs et quels mots montent, lesquels baissent
export function BourseView({ rows, scope, base }: ViewProps) {
  const mid = Date.now() - (periodHours(base) * H) / 2;
  const a = rows.filter((r) => t(r) < mid);
  const b = rows.filter((r) => t(r) >= mid);
  if (a.length < 3 || b.length < 3) return <Empty>Il faut au moins 3 news dans chaque moitié de la période pour coter les sujets ({a.length} puis {b.length} {scope}).</Empty>;
  const { index } = wordIndex(rows);
  const quotes = [
    ...WIDE_ACTORS.map((x) => ({ name: x.name, kind: "acteur", hits: rows.filter((r) => x.test(r.title_fr ?? "")) })),
    ...[...index.entries()].filter(([, rs]) => rs.length >= 3).map(([w, rs]) => ({ name: w, kind: "mot", hits: rs })),
  ]
    .map((q) => {
      const x = q.hits.filter((r) => t(r) < mid).length;
      const y = q.hits.length - x;
      // Parts de chaque moitié, pour comparer des moitiés de tailles différentes
      const pa = x / a.length;
      const pb = y / b.length;
      return { ...q, x, y, d: pb - pa, ratio: pa ? (pb - pa) / pa : null };
    })
    .filter((q) => q.x + q.y >= 3);
  const up = [...quotes].filter((q) => q.d > 0).sort((p, q) => q.d - p.d).slice(0, 8);
  const down = [...quotes].filter((q) => q.d < 0).sort((p, q) => p.d - q.d).slice(0, 8);
  const Row = ({ q, rising }: { q: (typeof quotes)[number]; rising: boolean }) => (
    <li className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3 border-b border-line py-2 text-sm last:border-b-0">
      <span className="min-w-0 text-body">
        {q.name} <span className="text-xs text-subtle">{q.kind}</span>
      </span>
      <span className="tabular-nums text-subtle">{q.x === 0 ? `absent puis ${q.y}` : `${q.x} puis ${q.y}`}</span>
      <span className={`flex w-20 items-center justify-end gap-1 tabular-nums ${rising ? "text-accent" : "text-muted"}`}>
        {rising ? <IconTrendUp /> : <IconTrendDown />}
        {`${q.d > 0 ? "+" : ""}${(Math.round(q.d * 1000) / 10).toLocaleString("fr-FR")} pt`}
      </span>
    </li>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        La cote de chaque acteur et de chaque mot fréquent {scope} : sa part des titres dans la seconde moitié de la période ({b.length} news) comparée à la première ({a.length} news). L&apos;écart est donné en points de pourcentage. Au moins 3 mentions pour être coté.
      </p>
      <div className="grid gap-8 md:grid-cols-2">
        <section className="flex flex-col">
          <TierTitle>En hausse</TierTitle>
          {up.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {up.map((q) => (
                <Row key={`${q.kind}-${q.name}`} q={q} rising />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">{quotes.length ? "Rien ne monte." : "Aucun sujet n'atteint 3 mentions."}</p>
          )}
        </section>
        <section className="flex flex-col">
          <TierTitle>En baisse</TierTitle>
          {down.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {down.map((q) => (
                <Row key={`${q.kind}-${q.name}`} q={q} rising={false} />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">{quotes.length ? "Rien ne baisse." : "Aucun sujet n'atteint 3 mentions."}</p>
          )}
        </section>
      </div>
    </div>
  );
}

// 13. Feux des sujets suivis : lequel de tes sujets demande ton attention ?
export async function FeuxView({ supabase, rows, scope, base }: ViewProps) {
  const { data: topics, error } = await supabase.from("topics").select("id, slug, name").order("name");
  if (error) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const list = (topics ?? []) as { id: number; slug: string; name: string }[];
  if (!list.length)
    return (
      <Empty>
        Tu ne suis encore aucun sujet.{" "}
        <Link href="/reglages" className="text-accent underline decoration-accent/40 underline-offset-4">
          Crée-les dans Réglages
        </Link>
      </Empty>
    );
  const byTopic = new Map<number, ViewRow[]>();
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const part of chunks(rows.map((r) => r.id))) {
    const { data, error: e } = await fetchPaged<{ cluster_id: number; topic_id: number }>((from, to) =>
      supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to),
    );
    if (e) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
    for (const row of data) {
      const r = byId.get(row.cluster_id);
      if (!r) continue;
      const g = byTopic.get(row.topic_id);
      if (g) g.push(r);
      else byTopic.set(row.topic_id, [r]);
    }
  }
  const LIGHT = {
    rouge: { label: "À voir maintenant", cls: "bg-rose-500" },
    orange: { label: "À surveiller", cls: "bg-amber-400" },
    vert: { label: "Calme", cls: "bg-emerald-500" },
    gris: { label: "Rien de neuf", cls: "bg-line-strong" },
  } as const;
  const lights = list
    .map((tp) => {
      const items = [...(byTopic.get(tp.id) ?? [])].sort(byImportance);
      const light: keyof typeof LIGHT = items.some((r) => r.m === "majeure") ? "rouge" : items.some((r) => r.m === "notable") ? "orange" : items.length ? "vert" : "gris";
      return { ...tp, items, light };
    })
    .sort((a, b) => ["rouge", "orange", "vert", "gris"].indexOf(a.light) - ["rouge", "orange", "vert", "gris"].indexOf(b.light) || b.items.length - a.items.length);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Un feu par sujet suivi {scope} : rouge s&apos;il a une majeure, orange une notable, vert des news mineures seulement, gris aucune news sur la période.</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {lights.map((x) => (
          <li key={x.id} className="flex items-start gap-4 rounded-xl border border-line bg-card p-4">
            <span className="flex flex-col gap-1 rounded-lg bg-[#0c0e12] p-1.5" aria-hidden="true">
              {(["rouge", "orange", "vert"] as const).map((k) => (
                <span key={k} className={`size-3.5 rounded-full ${x.light === k ? LIGHT[k].cls : "bg-line"}`} />
              ))}
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <Link href={`/fil?sujet=${encodeURIComponent(x.slug)}`} className="font-serif text-lg font-semibold text-fg hover:text-accent">
                {x.name}
              </Link>
              <span className="text-xs text-subtle">
                {LIGHT[x.light].label} · {plural(x.items.length, "news")}
              </span>
              {x.items[0] && (
                <Link href={loupe(base, x.items[0].id)} className="text-sm text-muted hover:text-fg">
                  {title(x.items[0])}
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
