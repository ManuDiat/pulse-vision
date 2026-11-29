/**
 * Vues du lot 21 : toi (galeries 2, 3 et 4). Composants serveur, aucune donnée nouvelle :
 * tes avis (verdict), les scores, et ce que le site a montré et que tu as ouvert (table interactions, suivie depuis le 28/11).
 * Le temps passé sur une news n'est pas mesuré.
 */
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
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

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
type Judged = { id: number; title_fr: string | null; relevance: number | null; verdict: number; verdict_at: string | null; first_at: string; category: string | null; scope: number | null; consequence: number | null; source_count: number };
async function judgedSince(supabase: ViewProps["supabase"], since: number | null) {
  return fetchPaged<Judged>((from, to) => {
    let q = supabase.from("clusters").select("id, title_fr, relevance, verdict, verdict_at, first_at, category, scope, consequence, source_count").not("verdict", "is", null);
    if (since != null) q = q.gte("first_at", new Date(since).toISOString());
    return q.order("first_at", { ascending: false }).order("id").range(from, to);
  }, 5000);
}
const JLine = ({ j, base, note }: { j: Judged; base: ViewBase; note: React.ReactNode }) => (
  <li className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
    <Link href={loupe(base, j.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
      <Dot slug={j.category} />
      {j.title_fr ?? "Sans titre"}
    </Link>
    <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">{note}</span>
  </li>
);

// G3 40. Erreurs de pronostic : les news où la pertinence calculée s'écartait le plus de ton avis
export async function ErreursPronosticView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const { data, error } = await judgedSince(supabase, since);
  if (error) return <Failed />;
  const scored = data.filter((j) => j.relevance != null);
  const gap = (j: Judged) => (j.verdict === 1 ? 100 - j.relevance! : j.relevance!);
  const list = scored.filter((j) => gap(j) >= 40).sort((a, b) => gap(b) - gap(a) || b.id - a.id);
  if (!scored.length) return <Empty>Aucun avis donné {scope} sur une news notée.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Parmi les {plural(scored.length, "news")} {scope} sur lesquelles tu as donné un avis, celles où la pertinence calculée (0 à 100) se trompait le plus : marquées « intéressant » avec une note basse, ou
        « pas pour moi » avec une note haute. Écart de 40 points au moins. {list.length ? "" : "Aucune ici : le calcul suivait bien tes avis."}
      </p>
      {list.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.slice(0, 40).map((j) => (
            <JLine key={j.id} j={j} base={base} note={`${j.verdict === 1 ? "intéressant" : "pas pour moi"}, pertinence ${j.relevance}`} />
          ))}
        </ul>
      )}
    </div>
  );
}

// G3 45. Regrets possibles : les news écartées qui ont pris de l'ampleur ensuite
export async function RegretsView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const { data, error } = await judgedSince(supabase, since);
  if (error) return <Failed />;
  const out = data.filter((j) => j.verdict === -1);
  if (!out.length) return <Empty>Aucune news marquée « pas pour moi » {scope}.</Empty>;
  const big = out.map((j) => ({ j, m: magnitudeOf(j.scope, j.consequence, j.source_count) })).filter((x) => x.m !== "mineure").sort((a, b) => RANK[b.m] - RANK[a.m] || b.j.source_count - a.j.source_count);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Sur {plural(out.length, "news")} marquées « pas pour moi » {scope}, celles qui sont aujourd&apos;hui notables ou majeures (portée, conséquence et reprise actuelles). Le nombre d&apos;articles est celui
        d&apos;aujourd&apos;hui ; on ne sait pas combien il y en avait quand tu l&apos;as écartée. {big.length ? "" : "Aucune n'a pris d'ampleur."}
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
    </div>
  );
}

// G3 43. Raisons du score : ce qui fait monter ou baisser une news dans l'ordre
export function RaisonsScoreView({ rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows].sort(byImportance).slice(0, 30);
  const asked = params.news ? Number(params.news) : null;
  const r = rows.find((x) => x.id === asked) ?? list[0];
  const half = halfLifeFor(periodHours(base));
  const input = { scope: r.scope, consequence: r.consequence, editors: r.editors, pressReliability: r.press_reliability, relevance: r.relevance, verdict: r.verdict, followed: r.followed, first_at: r.first_at };
  const ai = 25 * ((r.scope ?? 0) + (r.consequence ?? 0));
  const world = worldScore(input);
  const me = meScore(input);
  const weight = weightOf(input);
  const fresh = freshness(r.first_at, half);
  const Bar = ({ label, value, max = 100, note }: { label: string; value: number; max?: number; note: string }) => (
    <li className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-body">{label}</span>
        <span className="tabular-nums text-fg">{Math.round(value * 10) / 10}</span>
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
        Le détail du calcul qui range une news : sa note Monde, sa note Toi, son poids (0,9 × la plus forte + 0,1 × l&apos;autre) puis la fraîcheur. Choisis une des 30 news les plus importantes {scope}.
      </p>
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
            <Bar label="Portée et conséquence (IA)" value={ai} note={r.scope == null ? "pas encore notée par l'IA" : `portée ${r.scope}/2, conséquence ${r.consequence}/2, 25 points chacune`} />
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
          {r.verdict === 1 && <p className="m-0 text-xs text-subtle">Tu l&apos;as marquée « intéressant » : la note Toi passe à 100.</p>}
        </section>
      </div>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        <Bar label="Poids" value={weight} note={`0,9 × ${Math.round(Math.max(world, me))} + 0,1 × ${Math.round(Math.min(world, me))}`} />
        <Bar label="Fraîcheur" value={fresh} max={1} note={`multiplie le poids : 1 à l'apparition, jamais sous 0,5 (demi-vie ${half} h)`} />
        <Bar label="Priorité finale" value={weight * fresh} note="c'est elle qui range la news dans le Fil et le Briefing" />
      </ul>
    </div>
  );
}

// G4 168. Mon journal : tes news « intéressant », rangées par semaine
export async function MonJournalView({ supabase, base }: ViewProps) {
  const { data, error } = await judgedSince(supabase, null);
  if (error) return <Failed />;
  const liked = data.filter((j) => j.verdict === 1).sort((a, b) => Date.parse(b.verdict_at ?? b.first_at) - Date.parse(a.verdict_at ?? a.first_at));
  if (!liked.length) return <Empty>Aucune news marquée « intéressant » pour l&apos;instant.</Empty>;
  const weekOf = (iso: string) => {
    const day = new Date(`${dayOf(Date.parse(iso))}T12:00:00Z`);
    const monday = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * D);
    return monday.toISOString().slice(0, 10);
  };
  const weeks = new Map<string, Judged[]>();
  for (const j of liked) {
    const w = weekOf(j.verdict_at ?? j.first_at);
    weeks.set(w, [...(weeks.get(w) ?? []), j]);
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Toutes tes news marquées « intéressant », semaine par semaine (semaine du lundi, à la date de ton avis), comme un carnet. La période et le thème choisis plus haut ne s&apos;appliquent pas ici.
      </p>
      {[...weeks].map(([w, list]) => (
        <section key={w} aria-labelledby={`sem-${w}`} className="flex flex-col gap-2">
          <h2 id={`sem-${w}`} className="m-0 border-b border-line-strong pb-1 font-serif text-lg font-bold">
            Semaine du {new Date(`${w}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}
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
  const since = Date.now() - periodHours(base) * H;
  const { data, error } = await eventsSince(supabase, since, OPEN_KINDS);
  if (error) return <Failed />;
  const catOf = new Map(rows.map((r) => [r.id, r.category]));
  const opened = [...new Set(data.map((e) => e.cluster_id))].filter((id) => catOf.has(id));
  const majors = rows.filter((r) => r.m === "majeure" || r.m === "notable");
  if (!opened.length) return <Empty>Tu n&apos;as ouvert aucune news {scope}.{trackNote(since)}</Empty>;
  const lines = cats.map((c) => ({ c, mine: opened.filter((id) => catOf.get(id) === c.slug).length, world: majors.filter((r) => r.category === c.slug).length }));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème, deux barres : la part des {plural(opened.length, "news")} que tu as ouvertes {scope} (article, version longue, détail), et la part des {majors.length} news notables ou majeures. Un
        thème où ta barre est bien plus courte est un angle mort possible.{trackNote(since)}
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {lines.map(({ c, mine, world }) => (
          <li key={c.slug} className="flex flex-col gap-1">
            <span className="flex items-center gap-2 text-sm text-body">
              <Dot slug={c.slug} />
              {c.name}
            </span>
            {[
              ["Tes lectures", pct(mine, opened.length), mine],
              ["Le monde", pct(world, majors.length), world],
            ].map(([label, p, n]) => (
              <span key={label as string} className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-xs text-subtle">{label}</span>
                <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-2 rounded-full" style={{ width: `${p}%`, background: label === "Tes lectures" ? "var(--color-accent)" : colorOf(c.slug) }} />
                </span>
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-subtle">
                  {p} % ({n})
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
        Les thèmes et rédactions qui ont publié au moins 3 news {scope}, dont tu n&apos;as ouvert aucune depuis 14 jours (article, version longue ou détail).{trackNote(since)}
      </p>
      <section aria-label="Thèmes" className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">Thèmes ({themes.length})</h2>
        {!themes.length ? (
          <p className="m-0 text-sm text-muted">Aucun : tu as ouvert au moins une news dans chaque thème actif.</p>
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
          <p className="m-0 text-sm text-muted">Aucune.</p>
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
  const seen = new Set(data.filter((e) => ids.has(e.cluster_id)).map((e) => e.cluster_id));
  const read = new Set(data.filter((e) => ids.has(e.cluster_id) && OPEN_KINDS.includes(e.kind)).map((e) => e.cluster_id));
  const total = todayRows.length;
  const unseen = total - seen.size;
  const top = unseen / total;
  const bottom = read.size / total;
  const left = todayRows.filter((r) => !seen.has(r.id)).sort(byImportance).slice(0, 8);
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-8">
      <figure className="m-0 flex flex-col items-center gap-2">
        <svg viewBox="0 0 120 200" width="120" height="200" role="img" aria-label={`${unseen} news pas encore vues, ${read.size} lues, sur ${total}`}>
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
          Les {plural(total, "news")} parues aujourd&apos;hui (depuis minuit, heure locale). Une news « vue » a été affichée à l&apos;écran ; « ouverte » veut dire article, version longue ou détail. Le
          sablier se vide quand tu as tout parcouru. {seen.size - read.size > 0 ? `${seen.size - read.size} vues sans être ouvertes.` : ""}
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
    const { data: cs, error: e2 } = await supabase.from("clusters").select("id, title_fr, category").in("id", part);
    if (e2) return <Failed />;
    for (const c of cs ?? []) titles.set(c.id, { t: c.title_fr ?? "Sans titre", c: c.category });
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Ce que tu as ouvert {scope}, jour par jour (heure locale), avec la façon de l&apos;ouvrir. Le temps passé n&apos;est pas mesuré.{capped ? " Liste plafonnée aux 30 000 événements les plus récents." : ""}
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
  if (!missed.length) return <Empty>Rien de neuf {scope} dans les affaires que tu as suivies : tu es à jour.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les affaires (dossiers) où tu as ouvert au moins une news depuis 14 jours, et leurs épisodes parus {scope} après ta dernière ouverture dans ce dossier.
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
  const [{ data, error }, { data: judged, error: e2 }] = await Promise.all([eventsSince(supabase, since), judgedSince(supabase, since)]);
  if (error || e2) return <Failed />;
  const shown = new Set(data.map((e) => e.cluster_id));
  const opened = new Set(data.filter((e) => OPEN_KINDS.includes(e.kind)).map((e) => e.cluster_id));
  const rated = new Set(judged.map((j) => j.id));
  const relOf = new Map<number, number | null>([...rows.map((r) => [r.id, r.relevance] as const), ...judged.map((j) => [j.id, j.relevance] as const)]);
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
        Les news {scope} par tranche de pertinence calculée : combien ont été affichées à l&apos;écran, ouvertes, puis notées par toi. Les tranches basses sont souvent peu montrées : ton avis ne peut pas corriger
        ce que tu ne vois pas.{trackNote(since)}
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
                Notées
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
                  {b.shown} <span className="text-xs text-subtle">({pct(b.shown, b.n)} %)</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted">
                  {b.opened} <span className="text-xs text-subtle">({pct(b.opened, b.n)} %)</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted">
                  {b.rated} <span className="text-xs text-subtle">({pct(b.rated, b.n)} %)</span>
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
  const [{ data, error }, { data: judged, error: e2 }] = await Promise.all([eventsSince(supabase, since, ["impression"]), judgedSince(supabase, since)]);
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
        Pour le Briefing et le Fil, la profondeur où tu t&apos;arrêtes d&apos;habitude (rang du dernier titre affiché, médiane de tes visites {scope}), puis tes news « intéressant » affichées avant cette ligne
        et après. Beaucoup d&apos;avis après la ligne voudrait dire que de bonnes news arrivent trop bas.{trackNote(since)}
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
                  {plural(b.before, "avis")} « intéressant » au-dessus de la ligne, {b.after} en dessous.
                </p>
              </>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
