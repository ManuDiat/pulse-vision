/**
 * Vues du lot 21 : toi (galeries 2, 3 et 4). Composants serveur, aucune donnée nouvelle :
 * tes avis (verdict), les scores, et ce que le site a montré et que tu as ouvert (table interactions, suivie depuis le 28/11).
 * Le temps passé sur une news n'est pas mesuré. Le site n'a qu'un lecteur (accès par mot de passe) : toutes les
 * interactions et tous les avis sont les siens.
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge } from "@/components/Magnitude";
import { sourceData } from "@/components/ViewsSources";
import { dayLabel, dayOf, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { magnitudeOf } from "@/lib/magnitude";
import { freshness, halfLifeFor, meScore, weightOf, worldScore } from "@/lib/priority";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow, themesOf } from "@/lib/viewdata";

const H = 3600_000;
const D = 24 * H;
const TZ = "Asia/Dubai";
const TRACK_START = Date.parse("2026-11-28T00:00:00+04:00");
const OPEN_KINDS = ["open_source", "open_long_fr", "expand", "date_cle"];
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) : 0);
const pctText = (n: number, d: number) => (d ? `${pct(n, d)} %` : "–");
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
const hm = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const trackNote = (since: number) => (since < TRACK_START ? " Le suivi de ce que tu ouvres a commencé le 28/11 : avant, rien n'est compté." : "");

type Ev = { cluster_id: number; kind: string; at: string; session: string; page: string; rank: number | null };
/** Ce que le site a montré et ce que tu as ouvert depuis `since` (plafonné, les plus récents d'abord) */
async function eventsSince(supabase: ViewProps["supabase"], since: number, kinds?: string[]) {
  const { data, error } = await fetchPaged<Ev>(
    (from, to) => {
      let q = supabase.from("interactions").select("cluster_id, kind, at, session, page, rank").gte("at", new Date(since).toISOString());
      if (kinds) q = q.in("kind", kinds);
      return q.order("at", { ascending: false }).order("id").range(from, to);
    },
    30000,
  );
  return { data, error, capped: data.length >= 30000 };
}
type Judged = TitleFields & { shown?: string | null } & { id: number; title_fr: string | null; relevance: number | null; verdict: number; verdict_at: string | null; first_at: string; category: string | null; scope: number | null; consequence: number | null; source_count: number };
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const JUDGED_MAX = 5000;
/**
 * Avis donnés depuis `since` (date de l'avis ; un avis sans date est situé à l'apparition de la news),
 * dans le thème choisi, éventuellement d'un seul sens. Les plus récents d'abord ; `capped` signale le plafond.
 */
async function judgedSince(supabase: ViewProps["supabase"], since: number | null, opts: { theme?: string | null; verdict?: 1 | -1 } = {}) {
  const { data, error } = await fetchPaged<Judged>((from, to) => {
    let q = supabase.from("clusters").select(`id, title_fr, relevance, verdict, verdict_at, first_at, category, scope, consequence, source_count, ${TITLE_EXTRA}`);
    q = opts.verdict ? q.eq("verdict", opts.verdict) : q.not("verdict", "is", null);
    if (since != null) {
      const iso = new Date(since).toISOString();
      q = q.or(`verdict_at.gte.${iso},and(verdict_at.is.null,first_at.gte.${iso})`);
    }
    if (opts.theme) q = q.in("category", opts.theme.split(","));
    return q.order("verdict_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).range(from, to);
  }, JUDGED_MAX);
  await withShown(data);
  return { data, error, capped: data.length >= JUDGED_MAX };
}
const cappedNote = (capped: boolean) => (capped ? ` Calcul sur les ${JUDGED_MAX} avis les plus récents.` : "");
const JLine = ({ j, base, note }: { j: Judged; base: ViewBase; note: React.ReactNode }) => (
  <li className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
    <Link href={loupe(base, j.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
      <Dot slug={j.category} />
      {(j.shown ?? j.title_fr) ?? `Sans titre (news ${j.id})`}
    </Link>
    <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">{note}</span>
  </li>
);

// G3 40. Erreurs de pronostic : les news où la pertinence calculée s'écartait le plus de ton avis
export async function ErreursPronosticView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const { data, error, capped } = await judgedSince(supabase, since, { theme: base.theme });
  if (error) return <Failed />;
  const scored = data.filter((j) => j.relevance != null);
  const gap = (j: Judged) => (j.verdict === 1 ? 100 - j.relevance! : j.relevance!);
  const list = scored.filter((j) => gap(j) >= 40).sort((a, b) => gap(b) - gap(a) || b.id - a.id);
  if (!scored.length) return <Empty>Aucun avis donné {scope} sur une news notée.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Écart entre la pertinence actuelle (0 à 100) et ton avis, pour les {plural(scored.length, "avis")} donnés {scope} sur une news notée : marquée « Plus comme ça » avec une note basse, ou « Moins comme ça »
        avec une note haute. Écart de 40 points au moins (100 moins la note pour « Plus comme ça », la note pour « Moins comme ça »).{cappedNote(capped)}{" "}
        {list.length ? "" : "Aucun écart d'au moins 40 points."}
      </p>
      {list.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.slice(0, 40).map((j) => (
            <JLine key={j.id} j={j} base={base} note={`${j.verdict === 1 ? "plus comme ça" : "moins comme ça"}, pertinence ${j.relevance}, écart ${gap(j)}`} />
          ))}
        </ul>
      )}
      <More shown={40} total={list.length} />
    </div>
  );
}

// G3 45. Regrets possibles : les news écartées qui ont pris de l'ampleur ensuite
export async function RegretsView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const { data: out, error, capped } = await judgedSince(supabase, since, { theme: base.theme, verdict: -1 });
  if (error) return <Failed />;
  if (!out.length) return <Empty>Aucune news marquée « Moins comme ça » {scope}.</Empty>;
  const big = out.map((j) => ({ j, m: magnitudeOf(j.scope, j.consequence, j.source_count) })).filter((x) => x.m !== "mineure").sort((a, b) => RANK[b.m] - RANK[a.m] || b.j.source_count - a.j.source_count);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Sujets écartés, aujourd&apos;hui notables ou majeurs : sur {plural(out.length, "news")} marquées « Moins comme ça » {scope}, celles dont la portée, la conséquence et la reprise actuelles en font une news
        notable ou majeure. Le nombre d&apos;articles est celui d&apos;aujourd&apos;hui ; on ne sait pas combien il y en avait quand tu l&apos;as écartée.{cappedNote(capped)}{" "}
        {big.length ? "" : "Aucun des sujets écartés n'est actuellement notable ou majeur."}
      </p>
      {big.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {big.slice(0, 40).map(({ j, m }) => (
            <JLine
              key={j.id}
              j={j}
              base={base}
              note={
                <span className="inline-flex items-center gap-2">
                  <MagnitudeBadge m={m} />
                  {plural(j.source_count, "article")}
                </span>
              }
            />
          ))}
        </ul>
      )}
      <More shown={40} total={big.length} />
    </div>
  );
}

// G3 43. Raisons du score : ce qui fait monter ou baisser une news dans l'ordre
export function RaisonsScoreView({ rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows].sort(byImportance).slice(0, 30);
  const asked = params.news ? Number(params.news) : null;
  const found = rows.find((x) => x.id === asked);
  const r = found ?? list[0];
  if (!list.some((x) => x.id === r.id)) list.unshift(r);
  const fellBack = asked != null && !found;
  const half = halfLifeFor(periodHours(base));
  const input = { scope: r.scope, consequence: r.consequence, editors: r.editors, pressReliability: r.press_reliability, relevance: r.relevance, verdict: r.verdict, followed: r.followed, first_at: r.first_at };
  const ai = 25 * ((r.scope ?? 0) + (r.consequence ?? 0));
  const world = worldScore(input);
  const me = meScore(input);
  const weight = weightOf(input);
  const fresh = freshness(r.first_at, half);
  const Bar = ({ label, value, max = 100, unit = "points", note }: { label: string; value: number; max?: number; unit?: string; note: string }) => (
    <li className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-body">{label}</span>
        <span className="tabular-nums text-fg">
          {(Math.round(value * 100) / 100).toLocaleString("fr-FR")} <span className="text-xs text-subtle">{unit === "points" ? `sur ${max}` : unit}</span>
        </span>
      </span>
      <span className="h-2 rounded-full bg-line" aria-hidden="true">
        <span className="block h-2 rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
      </span>
      <span className="text-xs text-subtle">{note}</span>
    </li>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Le détail du calcul qui range une news : sa note Monde, sa note Toi, son poids (0,9 × la plus forte + 0,1 × l&apos;autre) puis la fraîcheur. Choisis une des 30 news les plus importantes {scope}. Les
        totaux viennent du calcul du site ; le détail de chaque part est une explication, arrondie.
      </p>
      {fellBack && <p className="m-0 text-xs text-subtle">La news demandée n&apos;est pas dans la période : voici la plus importante à la place.</p>}
      <details className="rounded-xl border border-line px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">Choisir une autre news</summary>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {list.map((x) => (
            <li key={x.id}>
              <Link href={viewHref(base, "raisons-score", { news: x.id })} aria-current={x.id === r.id ? "true" : undefined} className={`flex min-h-10 items-baseline gap-2 py-1 text-sm ${x.id === r.id ? "font-semibold text-fg" : "text-muted hover:text-fg"}`}>
                <Dot slug={x.category} />
                {title(x)}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <h2 className="m-0 flex flex-wrap items-center gap-2 font-serif text-xl font-bold [overflow-wrap:anywhere]">
        <MagnitudeBadge m={r.m} />
        <Link href={loupe(base, r.id)} className="hover:text-accent">
          {title(r)}
        </Link>
      </h2>
      <div className="grid gap-6 md:grid-cols-2">
        <section aria-label="Monde" className="flex flex-col gap-3">
          <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">Monde : {Math.round(world)}</h3>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            <Bar
              label="Portée et conséquence (IA)"
              value={ai}
              note={`portée ${r.scope == null ? "pas encore notée" : `${r.scope}/2`}, conséquence ${r.consequence == null ? "pas encore notée" : `${r.consequence}/2`} ; 25 points par point de portée ou de conséquence`}
            />
            <Bar label="Plancher par la reprise" value={r.editors >= 5 ? Math.min(100, 10 * (r.editors + 1)) : 0} note={`${plural(r.editors, "rédaction")} ; le plancher joue à partir de 5`} />
          </ul>
          {r.editors <= 1 && r.press_reliability != null && r.press_reliability <= 2 && <p className="m-0 text-xs text-subtle">Source unique peu fiable : la note Monde est plafonnée à 50.</p>}
        </section>
        <section aria-label="Toi" className="flex flex-col gap-3">
          <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">Toi : {Math.round(me)}</h3>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            <Bar label="Pertinence apprise" value={r.relevance ?? 50} note={r.relevance == null ? "pas encore notée : 50 par défaut" : "d'après tes avis passés"} />
            <Bar label="Sujet suivi" value={r.followed ? 15 : 0} max={15} note={r.followed ? "+15 : la news touche un de tes sujets" : "aucun de tes sujets"} />
          </ul>
          {r.verdict === 1 && <p className="m-0 text-xs text-subtle">Tu l&apos;as marquée « Plus comme ça » : la note Toi passe à 100.</p>}
        </section>
      </div>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        <Bar label="Poids" value={weight} note={`0,9 × ${Math.round(Math.max(world, me))} + 0,1 × ${Math.round(Math.min(world, me))}`} />
        <Bar label="Fraîcheur" value={fresh} max={1} unit="multiplicateur" note={`multiplie le poids : 1 à l'apparition, jamais sous 0,5 (demi-vie ${half} h)`} />
        <Bar label="Priorité finale" value={weight * fresh} note="c'est elle qui range la news dans le Fil et le Briefing" />
      </ul>
    </div>
  );
}

// G4 168. Mon journal : tes news « intéressant », rangées par semaine
export async function MonJournalView({ supabase, base }: ViewProps) {
  const { data: liked, error, capped } = await judgedSince(supabase, null, { verdict: 1 });
  if (error) return <Failed />;
  if (!liked.length) return <Empty>Aucune news marquée « Plus comme ça » pour l&apos;instant.</Empty>;
  const weekOf = (iso: string) => {
    const day = new Date(`${dayOf(Date.parse(iso))}T12:00:00Z`);
    const monday = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * D);
    return monday.toISOString().slice(0, 10);
  };
  // Les avis sans date (donnés avant leur enregistrement) vont dans une section à part
  const weeks = new Map<string, Judged[]>();
  for (const j of liked) {
    const w = j.verdict_at ? weekOf(j.verdict_at) : "inconnue";
    const list = weeks.get(w);
    if (list) list.push(j);
    else weeks.set(w, [j]);
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Toutes tes news marquées « Plus comme ça », semaine par semaine (semaine du lundi, à la date de ton avis), comme un carnet. La période et le thème choisis plus haut ne s&apos;appliquent pas ici.
        {cappedNote(capped)}
      </p>
      {[...weeks].map(([w, list]) => (
        <section key={w} aria-labelledby={`sem-${w}`} className="flex flex-col gap-2">
          <h2 id={`sem-${w}`} className="m-0 border-b border-line-strong pb-1 font-serif text-lg font-bold">
            {w === "inconnue" ? "Date de l'avis inconnue" : `Semaine du ${new Date(`${w}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`}
            <span className="ml-2 font-sans text-xs font-normal text-subtle">{plural(list.length, "news")}</span>
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {list.map((j) => (
              <JLine key={j.id} j={j} base={base} note={j.verdict_at ? dayLabel(dayOf(Date.parse(j.verdict_at))) : ""} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// G3 46. Mes lectures contre le monde : par thème, la part de tes lectures et la part des news majeures
export async function LecturesMondeView({ supabase, rows, cats, scope, base }: ViewProps) {
  // Fenêtre commune : les ouvertures ne sont comptées que depuis le début du suivi
  const asked = Date.now() - periodHours(base) * H;
  const since = Math.max(asked, TRACK_START);
  const { data, error, capped } = await eventsSince(supabase, since, OPEN_KINDS);
  if (error) return <Failed />;
  // Thème de chaque news ouverte, lu en base : elle peut être hors des news de la période
  const ids = [...new Set(data.map((e) => e.cluster_id))];
  const catOf = new Map<number, string | null>();
  for (const part of chunks(ids)) {
    const { data: cs, error: e2 } = await supabase.from("clusters").select("id, category").in("id", part);
    if (e2) return <Failed />;
    for (const c of (cs ?? []) as { id: number; category: string | null }[]) catOf.set(c.id, c.category);
  }
  const opened = ids.filter((id) => catOf.has(id) && (!base.theme || themesOf(base).includes(catOf.get(id) ?? "")));
  const majors = rows.filter((r) => (r.m === "majeure" || r.m === "notable") && t(r) >= since);
  if (!opened.length) return <Empty>Tu n&apos;as ouvert aucune news {scope}.{trackNote(asked)}</Empty>;
  const known = new Set(cats.map((c) => c.slug));
  const lines = [
    ...cats.map((c) => ({ key: c.slug, name: c.name, slug: c.slug as string | null, mine: opened.filter((id) => catOf.get(id) === c.slug).length, world: majors.filter((r) => r.category === c.slug).length })),
    { key: "_", name: "Sans thème identifié", slug: null, mine: opened.filter((id) => !known.has(catOf.get(id) ?? "")).length, world: majors.filter((r) => !known.has(r.category ?? "")).length },
  ].filter((l) => l.mine || l.world);
  const from = new Date(since).toLocaleString("fr-FR", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème, deux barres sur la même fenêtre (depuis le {from}, heure locale) : la part des {plural(opened.length, "news")} avec une ouverture ou une interaction (article, version longue, détail, date
        clé), et la part des {majors.length} news notables ou majeures du site. Un thème où ta barre est bien plus courte est un angle mort possible.{trackNote(asked)}
        {capped ? " Ouvertures plafonnées aux 30 000 événements les plus récents." : ""}
      </p>
      {!majors.length && <p className="m-0 text-xs text-subtle">Aucun sujet de référence (notable ou majeur) sur cette fenêtre.</p>}
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {lines.map((l) => (
          <li key={l.key} className="flex flex-col gap-1">
            <span className="flex items-center gap-2 text-sm text-body">
              <Dot slug={l.slug} />
              {l.name}
            </span>
            {(
              [
                ["Tes ouvertures", l.mine, opened.length],
                ["Le site", l.world, majors.length],
              ] as const
            ).map(([label, n, d]) => (
              <span key={label} className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-xs text-subtle">{label}</span>
                <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-2 rounded-full" style={{ width: `${pct(n, d)}%`, background: label === "Tes ouvertures" ? "var(--color-accent)" : l.slug ? colorOf(l.slug) : "var(--color-line-strong)" }} />
                </span>
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-subtle">
                  {pctText(n, d)} ({n})
                </span>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

// G3 48. Mes zones blanches : thèmes et rédactions qui publient beaucoup mais que tu n'as pas ouverts depuis 14 jours
export async function ZonesBlanchesView({ supabase, rows, cats, scope }: ViewProps) {
  const since = Date.now() - 14 * D;
  const [{ data, error }, d] = await Promise.all([eventsSince(supabase, since, OPEN_KINDS), sourceData(supabase, rows)]);
  if (error || d.error) return <Failed />;
  const openedIds = new Set(data.map((e) => e.cluster_id));
  const themes = cats
    .map((c) => ({ c, n: rows.filter((r) => r.category === c.slug).length }))
    .filter((x) => x.n >= 3 && !rows.some((r) => r.category === x.c.slug && openedIds.has(r.id)))
    .sort((a, b) => b.n - a.n);
  const editors = d.editors.filter((e) => e.pubs.length >= 3 && !e.pubs.some((p) => openedIds.has(p.cluster))).slice(0, 20);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les thèmes et rédactions qui ont publié au moins 3 news {scope}, dont aucune de ces news n&apos;a été ouverte depuis 14 jours (article, version longue, détail ou date clé). Pour une rédaction, une
        news ouverte compte même si tu as lu l&apos;article d&apos;une autre rédaction.{trackNote(since)}
      </p>
      <section aria-label="Thèmes" className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">Thèmes ({themes.length})</h2>
        {!themes.length ? (
          <p className="m-0 text-sm text-muted">Aucun thème ne remplit ces critères.</p>
        ) : (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {themes.map(({ c, n }) => (
              <li key={c.slug} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm text-body">
                <Dot slug={c.slug} />
                {c.name} <span className="text-xs text-subtle">{plural(n, "news")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Rédactions" className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">Rédactions ({editors.length})</h2>
        {!editors.length ? (
          <p className="m-0 text-sm text-muted">Aucune rédaction ne remplit ces critères.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {editors.map((e) => (
              <li key={e.slug} className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 text-sm last:border-b-0">
                <span className="text-body">{e.name}</span>
                <span className="text-xs tabular-nums text-subtle">{plural(e.pubs.length, "news")}, aucune ouverte</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// G3 100. Sablier du jour : en haut les news du jour pas encore vues, en bas celles lues
export async function SablierView({ supabase, rows, base }: ViewProps) {
  const today = dayOf(Date.now());
  const start = Date.parse(`${today}T00:00:00+04:00`);
  const todayRows = rows.filter((r) => t(r) >= start);
  if (periodHours(base) < 24) return <Empty>Choisis une période d&apos;au moins 24 heures : le sablier compte toute la journée.</Empty>;
  if (!todayRows.length) return <Empty>Aucune news aujourd&apos;hui pour l&apos;instant.</Empty>;
  const { data, error } = await eventsSince(supabase, start);
  if (error) return <Failed />;
  const ids = new Set(todayRows.map((r) => r.id));
  const seen = new Set(data.filter((e) => ids.has(e.cluster_id) && (e.kind === "impression" || OPEN_KINDS.includes(e.kind))).map((e) => e.cluster_id));
  const read = new Set(data.filter((e) => ids.has(e.cluster_id) && OPEN_KINDS.includes(e.kind)).map((e) => e.cluster_id));
  const total = todayRows.length;
  const unseen = total - seen.size;
  // Le remplissage suit la surface des triangles : hauteur √p en haut (pointe en bas), 1 − √(1 − p) en bas
  const top = Math.sqrt(unseen / total);
  const bottom = 1 - Math.sqrt(1 - read.size / total);
  const left = todayRows.filter((r) => !seen.has(r.id)).sort(byImportance).slice(0, 8);
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-8">
      <figure className="m-0 flex flex-col items-center gap-2">
        <svg viewBox="0 0 120 200" width="120" height="200" role="img" aria-label={`${unseen} news pas encore vues, ${read.size} ouvertes, sur ${total}`}>
          <defs>
            <clipPath id="sab-top">
              <polygon points="10,10 110,10 60,100" />
            </clipPath>
            <clipPath id="sab-bot">
              <polygon points="60,100 110,190 10,190" />
            </clipPath>
          </defs>
          <rect x="0" y={100 - 90 * top} width="120" height={90 * top} fill="var(--color-accent)" opacity="0.8" clipPath="url(#sab-top)" />
          <rect x="0" y={190 - 90 * bottom} width="120" height={90 * bottom} fill="var(--color-accent)" opacity="0.8" clipPath="url(#sab-bot)" />
          <polygon points="10,10 110,10 60,100 110,190 10,190 60,100" fill="none" stroke="var(--color-line-strong)" strokeWidth="2" />
        </svg>
        <figcaption className="text-center text-xs text-subtle">
          en haut : {unseen} pas encore vues
          <br />
          en bas : {read.size} ouvertes, sur {total}
        </figcaption>
      </figure>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="m-0 text-sm text-muted">
          Les {plural(total, "news")} parues aujourd&apos;hui (depuis minuit, heure locale). Une news « vue » a été affichée à l&apos;écran ou ouverte ; « ouverte » veut dire article, version longue, détail ou
          date clé. Le haut se vide à mesure que tu parcours, le bas se remplit de ce que tu ouvres. {seen.size - read.size > 0 ? `${seen.size - read.size} vues sans être ouvertes.` : ""}
        </p>
        {left.length > 0 && (
          <>
            <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">Les plus importantes pas encore vues</h2>
            <ul className="m-0 flex list-none flex-col p-0">
              {left.map((r) => (
                <li key={r.id} className="border-b border-line py-2 last:border-b-0">
                  <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                    <Dot slug={r.category} />
                    {title(r)}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

// G4 163. Historique de lecture : ce que tu as ouvert, jour par jour
const KIND_LABEL: Record<string, string> = { open_source: "article", open_long_fr: "version longue", expand: "détail", date_cle: "date clé" };
export async function HistoriqueView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const { data, error, capped } = await eventsSince(supabase, since, OPEN_KINDS);
  if (error) return <Failed />;
  if (!data.length) return <Empty>Tu n&apos;as rien ouvert {scope}.{trackNote(since)}</Empty>;
  // Une ligne par news et par jour : la première ouverture, avec toutes les façons de l'ouvrir
  const byDay = new Map<string, Map<number, { at: string; kinds: Set<string> }>>();
  for (const e of [...data].reverse()) {
    const day = dayOf(Date.parse(e.at));
    const m = byDay.get(day) ?? new Map();
    const cur = m.get(e.cluster_id) ?? { at: e.at, kinds: new Set<string>() };
    cur.kinds.add(e.kind);
    m.set(e.cluster_id, cur);
    byDay.set(day, m);
  }
  const ids = [...new Set(data.map((e) => e.cluster_id))];
  const titles = new Map<number, { t: string; c: string | null }>();
  for (const part of chunks(ids)) {
    const { data: cs, error: e2 } = await supabase.from("clusters").select(`id, title_fr, category, ${TITLE_EXTRA}`).in("id", part);
    if (e2) return <Failed />;
    for (const c of await withShown((cs ?? []) as (TitleFields & { id: number; category: string | null })[])) titles.set(c.id, { t: c.shown ?? "Sans titre", c: c.category });
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Ce que tu as ouvert {scope}, jour par jour (heure locale) : l&apos;heure est la première ouverture observée dans la période ce jour-là, suivie des façons de l&apos;ouvrir. Le temps passé n&apos;est pas
        mesuré.{capped ? " Liste plafonnée aux 30 000 événements les plus récents." : ""}
        {trackNote(since)}
      </p>
      {[...byDay]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([day, m]) => (
          <section key={day} aria-labelledby={`h-${day}`} className="flex flex-col gap-1">
            <h2 id={`h-${day}`} className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
              {dayLabel(day)} · {plural(m.size, "news")}
            </h2>
            <ul className="m-0 flex list-none flex-col p-0">
              {[...m]
                .sort((a, b) => b[1].at.localeCompare(a[1].at))
                .map(([id, v]) => (
                  <li key={id} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                    <Link href={loupe(base, id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                      <Dot slug={titles.get(id)?.c ?? null} />
                      {titles.get(id)?.t ?? `News ${id}`}
                    </Link>
                    <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">
                      {hm(v.at)} · {[...v.kinds].map((k) => KIND_LABEL[k] ?? k).join(", ")}
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

// G2. Depuis mon passage : les nouveaux épisodes des affaires où tu as déjà ouvert une news
export async function DepuisPassageView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  const since = Date.now() - 14 * D;
  const { data, error } = await eventsSince(supabase, since, OPEN_KINDS);
  if (error) return <Failed />;
  if (!data.length) return <Empty>Tu n&apos;as ouvert aucune news depuis 14 jours.{trackNote(since)}</Empty>;
  // Dossier de chaque news ouverte (elle peut être hors de la période)
  const ids = [...new Set(data.map((e) => e.cluster_id))];
  const dossierOf = new Map<number, number>();
  for (const part of chunks(ids)) {
    const { data: cs, error: e2 } = await supabase.from("clusters").select("id, dossier_id").in("id", part).not("dossier_id", "is", null);
    if (e2) return <Failed />;
    for (const c of cs ?? []) dossierOf.set(c.id, c.dossier_id);
  }
  const lastOpen = new Map<number, number>();
  for (const e of data) {
    const dId = dossierOf.get(e.cluster_id);
    if (dId == null) continue;
    lastOpen.set(dId, Math.max(lastOpen.get(dId) ?? 0, Date.parse(e.at)));
  }
  const missed = [...lastOpen]
    .map(([dId, last]) => ({ dId, last, fresh: rows.filter((r) => r.dossier_id === dId && t(r) > last).sort((a, b) => t(b) - t(a)) }))
    .filter((x) => x.fresh.length)
    .sort((a, b) => b.fresh.length - a.fresh.length);
  if (!missed.length) return <Empty>Aucun épisode paru {scope} depuis ta dernière ouverture dans les affaires que tu as ouvertes.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les affaires (dossiers) où tu as ouvert au moins une news depuis 14 jours, et leurs épisodes parus {scope} après ta dernière ouverture dans ce dossier (rouvrir un ancien épisode déplace ce repère).
      </p>
      {missed.map(({ dId, last, fresh }) => (
        <section key={dId} aria-labelledby={`dp-${dId}`} className="flex flex-col gap-1 rounded-xl border border-line bg-card p-3">
          <h2 id={`dp-${dId}`} className="m-0 flex flex-wrap items-baseline justify-between gap-2 text-base font-semibold">
            <Link href={viewHref(base, "loupe", { dossier: dId })} className="text-fg [overflow-wrap:anywhere] hover:text-accent">
              {dossiers.get(dId) ?? `Dossier ${dId}`}
            </Link>
            <span className="text-xs font-normal text-subtle">
              {plural(fresh.length, "nouveauté")} depuis {dayLabel(dayOf(last))} {new Date(last).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}
            </span>
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {fresh.slice(0, 6).map((r) => (
              <li key={r.id} className="border-b border-line py-1.5 last:border-b-0">
                <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                  <Dot slug={r.category} />
                  {title(r)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// G4 139. Avis sans exposition : par tranche de pertinence, combien de news sont affichées, ouvertes, notées
export async function AvisExpositionView({ supabase, rows, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  // Mêmes news pour toutes les colonnes : celles de la période (les news écartées n'y sont pas : leur avis est connu)
  const { data, error } = await eventsSince(supabase, since);
  if (error) return <Failed />;
  const shown = new Set(data.filter((e) => e.kind === "impression").map((e) => e.cluster_id));
  const opened = new Set(data.filter((e) => OPEN_KINDS.includes(e.kind)).map((e) => e.cluster_id));
  const rated = new Set(rows.filter((r) => r.verdict === 1).map((r) => r.id));
  const relOf = new Map<number, number | null>(rows.map((r) => [r.id, r.relevance] as const));
  const all = [...relOf.keys()];
  const buckets = [0, 20, 40, 60, 80].map((lo) => {
    const ids = all.filter((id) => {
      const v = relOf.get(id);
      return v != null && v >= lo && (lo === 80 ? v <= 100 : v < lo + 20);
    });
    return { lo, n: ids.length, shown: ids.filter((id) => shown.has(id)).length, opened: ids.filter((id) => opened.has(id)).length, rated: ids.filter((id) => rated.has(id)).length };
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les news {scope} par tranche de pertinence calculée : combien ont été affichées à l&apos;écran, combien ouvertes, combien marquées « Plus comme ça » (chaque part sur le nombre de news de la tranche ; les
        news écartées ne sont pas dans la période). Les tranches basses sont souvent peu montrées : ton avis ne peut pas corriger ce que tu ne vois pas.{trackNote(since)}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] border-collapse text-sm">
          <caption className="sr-only">Exposition et avis par tranche de pertinence</caption>
          <thead>
            <tr className="border-b border-line-strong text-left text-xs text-subtle">
              <th scope="col" className="py-2 pr-3 font-normal">
                Pertinence
              </th>
              <th scope="col" className="px-2 py-2 text-right font-normal">
                News
              </th>
              <th scope="col" className="px-2 py-2 text-right font-normal">
                Affichées
              </th>
              <th scope="col" className="px-2 py-2 text-right font-normal">
                Ouvertes
              </th>
              <th scope="col" className="px-2 py-2 text-right font-normal">
                Plus comme ça
              </th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.lo} className="border-b border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-body">
                  {b.lo} à {b.lo === 80 ? 100 : b.lo + 19}
                </th>
                <td className="px-2 py-2 text-right tabular-nums text-muted">{b.n}</td>
                <td className="px-2 py-2 text-right tabular-nums text-muted">
                  {b.shown} <span className="text-xs text-subtle">({pctText(b.shown, b.n)})</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted">
                  {b.opened} <span className="text-xs text-subtle">({pctText(b.opened, b.n)})</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted">
                  {b.rated} <span className="text-xs text-subtle">({pctText(b.rated, b.n)})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// G4 135. Budget de défilement : jusqu'où tu descends d'habitude, et les avis « intéressant » avant et après cette ligne
export async function BudgetDefilementView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const [{ data, error }, { data: judged, error: e2 }] = await Promise.all([eventsSince(supabase, since, ["impression"]), judgedSince(supabase, since, { verdict: 1 })]);
  if (error || e2) return <Failed />;
  const pages = ["briefing", "fil"];
  const liked = new Set(judged.filter((j) => j.verdict === 1).map((j) => j.id));
  const blocks = pages.map((page) => {
    const evs = data.filter((e) => e.page === page && e.rank != null);
    const deepest = new Map<string, number>();
    for (const e of evs) deepest.set(e.session, Math.max(deepest.get(e.session) ?? 0, e.rank!));
    const depths = [...deepest.values()].sort((a, b) => a - b);
    const typical = depths.length ? depths[Math.floor(depths.length / 2)] : null;
    // Rang le plus haut où chaque news aimée a été affichée sur cette page
    const bestRank = new Map<number, number>();
    for (const e of evs) if (liked.has(e.cluster_id)) bestRank.set(e.cluster_id, Math.min(bestRank.get(e.cluster_id) ?? Infinity, e.rank!));
    const before = typical == null ? 0 : [...bestRank.values()].filter((r) => r <= typical).length;
    return { page, sessions: depths.length, typical, before, after: bestRank.size - before };
  });
  if (blocks.every((b) => !b.sessions)) return <Empty>Aucun affichage suivi {scope}.{trackNote(since)}</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour le Briefing et le Fil, la profondeur où tu t&apos;arrêtes d&apos;habitude (rang maximal affiché par visite, médiane supérieure de tes visites {scope}), puis tes news « Plus comme ça » selon leur meilleur rang affiché, au-dessus ou en dessous
        de cette ligne (le rang au moment de l&apos;avis n&apos;est pas connu). Beaucoup d&apos;avis après la ligne voudrait dire que de bonnes news arrivent trop bas.{trackNote(since)}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {blocks.map((b) => (
          <section key={b.page} aria-label={b.page} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4">
            <h2 className="m-0 font-serif text-lg font-bold">{b.page === "fil" ? "Fil" : "Briefing"}</h2>
            {!b.sessions ? (
              <p className="m-0 text-sm text-muted">Pas de visite suivie.</p>
            ) : (
              <>
                <p className="m-0 text-sm text-body">
                  Tu descends d&apos;habitude jusqu&apos;au rang <span className="font-semibold text-fg">{b.typical! + 1}</span> ({plural(b.sessions, "visite")}).
                </p>
                <p className="m-0 border-t border-dashed border-accent/60 pt-2 text-sm text-muted">
                  {plural(b.before, "avis")} « Plus comme ça » au-dessus de la ligne, {b.after} en dessous.
                </p>
              </>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
