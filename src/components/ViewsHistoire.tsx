/**
 * Vues qui demandent de l'historique (2026-11-29, à la demande d'Emmanuel : toutes construites tout de suite,
 * le tri se fera ensuite). Tant que l'historique manque, chacune le dit et montre ce qu'elle peut déjà.
 * Les comptages longs se font côté base (migration 0043 : daily_counts, title_word_weeks, publisher_theme_counts).
 * Aucune IA. Composants serveur.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge } from "@/components/Magnitude";
import { pressData } from "@/components/ViewsDonnees";
import { wordsOf } from "@/components/ViewsLinks";
import { at, dayOf, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { magnitudeOf } from "@/lib/magnitude";
import { LIGHT_SELECT, byPriority, chunks, fetchPaged, rankRows, type LightRow, type Ranked } from "@/lib/tiers";
import { TITLE_EXTRA, shownNewsTitle, type TitleFields } from "@/lib/readlang";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewPeriod, type ViewRow, suivisOf } from "@/lib/viewdata";

const H = 3600_000;
const D = 24 * H;
const TZ = "Asia/Dubai";
/** Première collecte (minuit heure locale) : avant, la base n'a que des dates de publication éparses */
const COLLECT_START = Date.parse("2026-11-27T00:00:00+04:00");
const START_DAY = dayOf(COLLECT_START);

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-xs text-subtle">{children}</p>;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm ${on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`;
const sinceOf = (base: ViewBase) => Date.now() - (VIEW_PERIODS[base.periode as ViewPeriod] ?? VIEW_PERIODS["24h"])[1] * H;
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
/** Jours entiers collectés depuis la première collecte */
const collectedDays = () => Math.max(0, Math.floor((Date.now() - COLLECT_START) / D));
/** Les n derniers jours (heure locale), du plus ancien à aujourd'hui */
function lastDays(n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayOf(Date.now() - i * D));
  return [...new Set(out)];
}

/** Bandeau « en attente de données » : où en est l'historique, et quand la vue sera pleine */
function Waiting({ have, need, unit, when }: { have: number; need: number; unit: string; when: string }) {
  const ratio = Math.max(0, Math.min(1, have / need));
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed border-line-strong p-4">
      <p className="m-0 text-sm text-muted">
        <span className="font-semibold text-fg">En attente de données.</span> {plural(have, unit)} d&apos;historique sur {need} nécessaires : vue complète {when}. En attendant, elle montre ce qu&apos;elle peut déjà.
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={need} aria-valuenow={have} aria-label="Historique disponible">
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
    </div>
  );
}
const readyOn = (days: number) => new Date(COLLECT_START + days * D).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: TZ });

type Daily = { day: string; dimension: "total" | "category" | "topic"; key: string; label: string; n: number };
/** Les fonctions de la base renvoient au plus 1 000 lignes par appel : on pagine, dans un ordre stable */
async function dailyCounts(supabase: ViewProps["supabase"], days: number): Promise<Daily[] | null> {
  const { data, error } = await fetchPaged<Daily>(
    (from, to) => supabase.rpc("daily_counts", { p_days: days }).order("day").order("dimension").order("key").range(from, to),
    50000,
  );
  return error ? null : data;
}

// ───────────── Ampleur récurrente ─────────────

type Big = { id: number; first_at: string; category: string | null; title_fr: string | null; scope: number | null; consequence: number | null };
const monthKey = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).slice(0, 7);
const monthLabel = (k: string) => new Date(`${k}-15T12:00:00Z`).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });

// Quels thèmes et sujets suivis ont au moins une news majeure chaque mois
export async function AmpleurRecurrenteView({ supabase, cats, base }: ViewProps) {
  // Les news sont gardées 90 jours : au-delà, la vue ne peut plus remonter
  const since = Math.max(COLLECT_START, Date.now() - 90 * D);
  // Une majeure demande une conséquence de 2 ou au moins 5 rédactions : on ne lit que ces candidates
  const { data, error } = await fetchPaged<Big>(
    (from, to) =>
      supabase
        .from("clusters")
        .select("id, first_at, category, title_fr, scope, consequence")
        .gte("first_at", new Date(since).toISOString())
        .gt("source_count", 0)
        .eq("x_only", false)
        .not("scored_at", "is", null)
        .or("kind.is.null,kind.neq.depot")
        .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
        .or("consequence.eq.2,source_count.gte.5")
        .order("id")
        .range(from, to),
    200000,
  );
  if (error) return <Failed />;
  const editors = new Map<number, number>();
  const topicsOf = new Map<number, number[]>();
  for (const part of chunks(data.map((r) => r.id))) {
    const [ed, tp] = await Promise.all([
      fetchPaged<{ cluster_id: number; editors: number }>((from, to) => supabase.from("cluster_editors").select("cluster_id, editors").in("cluster_id", part).order("cluster_id").range(from, to), 100000),
      fetchPaged<{ cluster_id: number; topic_id: number }>((from, to) => supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to), 100000),
    ]);
    if (ed.error || tp.error) return <Failed />;
    for (const e of ed.data) editors.set(e.cluster_id, e.editors);
    for (const t of tp.data) {
      const l = topicsOf.get(t.cluster_id);
      if (l) l.push(t.topic_id);
      else topicsOf.set(t.cluster_id, [t.topic_id]);
    }
  }
  const { data: tps, error: te } = await supabase.from("topics").select("id, name").is("archived_at", null).order("position");
  if (te) return <Failed />;
  const majors = data.filter((r) => magnitudeOf(r.scope, r.consequence, editors.get(r.id) ?? 0) === "majeure");
  const months: string[] = [];
  for (let m = since; ; ) {
    const k = monthKey(m);
    if (!months.includes(k)) months.push(k);
    if (k === monthKey(Date.now())) break;
    m += 27 * D;
  }
  type Line = { key: string; name: string; slug: string | null; cells: Map<string, Big[]> };
  const lines: Line[] = [
    ...cats.map((c) => ({ key: `c:${c.slug}`, name: c.name, slug: c.slug, cells: new Map<string, Big[]>() })),
    ...((tps ?? []) as { id: number; name: string }[]).map((t) => ({ key: `t:${t.id}`, name: `Sujet : ${t.name}`, slug: null, cells: new Map<string, Big[]>() })),
  ];
  const byKey = new Map(lines.map((l) => [l.key, l]));
  for (const r of majors) {
    const k = monthKey(Date.parse(r.first_at));
    for (const lk of [r.category ? `c:${r.category}` : null, ...(topicsOf.get(r.id) ?? []).map((id) => `t:${id}`)]) {
      const l = lk ? byKey.get(lk) : undefined;
      if (!l) continue;
      const cell = l.cells.get(k);
      if (cell) cell.push(r);
      else l.cells.set(k, [r]);
    }
  }
  // Mois entièrement collectés : ni le mois en cours, ni un mois commencé avant la collecte ou coupé par la limite des 90 jours
  const monthStartMs = (k: string) => Date.parse(`${k}-01T00:00:00+04:00`);
  const full = months.filter((m) => m !== monthKey(Date.now()) && monthStartMs(m) >= since);
  const sorted = lines
    .map((l) => ({ ...l, every: full.length > 0 && full.every((m) => l.cells.has(m)), total: [...l.cells.values()].reduce((s, x) => s + x.length, 0) }))
    .sort((a, b) => Number(b.every) - Number(a.every) || b.cells.size - a.cells.size || b.total - a.total);
  const fullMonths = full.length;
  return (
    <div className="flex flex-col gap-5">
      {fullMonths < 3 && <Waiting have={fullMonths} need={3} unit="mois complet" when="début mars (décembre, janvier et février entiers)" />}
      <p className="m-0 text-sm text-muted">
        Pour chaque thème et chaque sujet suivi, le nombre de news majeures par mois. Un thème qui en a une tous les mois est un sujet de fond, pas un coup. La période choisie plus haut ne s&apos;applique pas ici.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-2 pr-3 font-normal">
                Thème ou sujet
              </th>
              {months.map((m) => (
                <th key={m} scope="col" className="px-2 py-2 text-center font-normal">
                  {monthLabel(m)}
                  {m === months[months.length - 1] ? " (en cours)" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((l) => (
              <tr key={l.key} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="flex items-center gap-2 text-body">
                    <Dot slug={l.slug} />
                    {l.name}
                    {l.every ? <span className="text-xs text-accent-fg">tous les mois complets</span> : null}
                  </span>
                </th>
                {months.map((m) => {
                  const cell = (l.cells.get(m) ?? []).sort((a, b) => (editors.get(b.id) ?? 0) - (editors.get(a.id) ?? 0));
                  return (
                    <td key={m} className="px-2 py-2 text-center align-top">
                      {cell.length ? (
                        <Link
                          href={loupe(base, cell[0].id)}
                          title={cell[0].title_fr ?? undefined}
                          aria-label={`${l.name}, ${monthLabel(m)} : ${plural(cell.length, "news majeure")}, ouvrir ${cell[0].title_fr ?? "la plus reprise"}`}
                          className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-full bg-accent-soft px-2 tabular-nums text-accent-fg hover:text-fg">
                          {cell.length}
                        </Link>
                      ) : (
                        <span className="text-subtle" aria-label="aucune">
                          ·
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>Le chiffre ouvre la majeure la plus reprise du mois. « Tous les mois complets » ne compte que les mois entièrement collectés. Les news sont gardées 90 jours : la vue couvre au plus les trois derniers mois. Collecte depuis le 27 novembre.</Note>
    </div>
  );
}

// ───────────── Il y a un mois ─────────────

/** Même jour du mois précédent, à la même heure ; un 31 devient le dernier jour du mois d'avant */
function oneMonthAgo(now: number): number {
  const local = new Date(now + 4 * H);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() - 1);
  const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(day, last));
  return local.getTime() - 4 * H;
}

async function lightBetween(supabase: ViewProps["supabase"], from: number, to: number) {
  return fetchPaged<LightRow>(
    (a, b) =>
      supabase
        .from("clusters")
        .select(`${LIGHT_SELECT}, ${TITLE_EXTRA}`)
        .gte("first_at", new Date(from).toISOString())
        .lt("first_at", new Date(to).toISOString())
        .gt("source_count", 0)
        .eq("x_only", false)
        .not("scored_at", "is", null)
        .or("kind.is.null,kind.neq.depot")
        .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
        .order("id")
        .range(a, b),
    8000,
  );
}

// Le Briefing d'il y a exactement un mois : la photo du classement de ce moment-là, sinon reconstitué
export async function IlYaUnMoisView({ supabase, base, readLang }: ViewProps) {
  const asView = (r: Ranked) => ({ ...r, kind: null, x_views: null, x_count: null, shown: shownNewsTitle(r as TitleFields, readLang), lang: (r as TitleFields).lang ?? null });
  const target = oneMonthAgo(Date.now());
  const early = target < COLLECT_START;
  // Avant la première collecte : on montre le plus ancien jour collecté, en attendant
  const shown = early ? COLLECT_START + D : target;
  const { data: shot, error: e0 } = await supabase.from("rank_snapshots").select("at").lte("at", new Date(shown).toISOString()).gte("at", new Date(shown - 2 * H).toISOString()).order("at", { ascending: false }).limit(1);
  if (e0) return <Failed />;
  const shotAt = (shot as { at: string }[] | null)?.[0]?.at ?? null;
  let list: { r: ViewRow; rank: number | null }[] = [];
  if (shotAt) {
    const { data: snap, error } = await supabase.from("rank_snapshots").select("cluster_id, rank").eq("at", shotAt).order("rank").limit(15);
    if (error) return <Failed />;
    const ranks = new Map(((snap ?? []) as { cluster_id: number; rank: number }[]).map((s) => [s.cluster_id, s.rank]));
    // Une news masquée depuis la photo ne réapparaît pas ; les autres gardent leur rang d'alors
    const { data: light, error: e1 } = await supabase
      .from("clusters")
      .select(`${LIGHT_SELECT}, ${TITLE_EXTRA}`)
      .in("id", [...ranks.keys()])
      .gt("source_count", 0)
      .eq("x_only", false)
      .or("kind.is.null,kind.neq.depot")
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (e1) return <Failed />;
    const ranked = await rankRows(supabase, (light ?? []) as LightRow[], 24);
    if (ranked.error) return <Failed />;
    list = ranked.rows.map((r) => ({ r: asView(r), rank: ranks.get(r.id) ?? null })).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  } else {
    const { data, error } = await lightBetween(supabase, shown - D, shown);
    if (error) return <Failed />;
    const ranked = await rankRows(supabase, data, 24);
    if (ranked.error) return <Failed />;
    list = ranked.rows
      .map(asView)
      .sort(byImportance)
      .slice(0, 15)
      .map((r) => ({ r, rank: null }));
  }
  const label = early
    ? `${new Date(COLLECT_START + H).toLocaleDateString("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" })}, premier jour collecté`
    : new Date(shown).toLocaleString("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="flex flex-col gap-5">
      {early && <Waiting have={collectedDays()} need={30} unit="jour" when={`le ${readyOn(30)}`} />}
      <header className="flex flex-col gap-1 border-b border-line-strong pb-3">
        <p className="m-0 text-xs uppercase tracking-[0.2em] text-subtle">{early ? "En attendant : le plus ancien jour disponible" : "Il y a un mois"}</p>
        <h2 className="m-0 font-serif text-2xl font-bold first-letter:uppercase">{label}</h2>
        <p className="m-0 text-sm text-muted">
          {shotAt
            ? `Le classement tel qu'il était à ${at(shotAt)} (photo prise à la collecte), avec l'ampleur et la reprise d'aujourd'hui pour voir ce qui a tenu.`
            : early
              ? "Reconstitué avec les news parues ce jour-là, rangées par ampleur et par poids, avec les scores d'aujourd'hui (il n'y a pas de photo du classement de ce jour)."
              : "Pas de photo du classement à ce moment-là : la liste est reconstituée avec les news parues dans les 24 h d'avant, rangées par ampleur et par poids, avec les scores d'aujourd'hui."}
        </p>
      </header>
      {!list.length ? (
        <Empty>Aucune news notée à ce moment-là.</Empty>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {list
            .filter((x) => x.r.title_fr)
            .map(({ r, rank }, i) => (
              <li key={r.id} className="flex items-baseline gap-3 border-b border-line py-2 last:border-b-0">
                <span className="w-6 shrink-0 text-right font-serif text-sm tabular-nums text-subtle">{rank ?? i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 text-body [overflow-wrap:anywhere] hover:text-fg">
                    <Dot slug={r.category} />
                    {title(r)}
                  </Link>
                  <span className="flex flex-wrap items-center gap-2 pl-4 text-xs text-subtle">
                    <MagnitudeBadge m={r.m} />
                    {plural(r.editors, "rédaction")} aujourd&apos;hui
                  </span>
                </span>
              </li>
            ))}
        </ol>
      )}
      <Note>Les photos du classement sont gardées 35 jours. La période et le thème choisis plus haut ne s&apos;appliquent pas ici.</Note>
    </div>
  );
}

// ───────────── Courbe de 90 jours ─────────────

// Un sujet suivi (ou un thème) jour par jour sur trois mois, avec sa moyenne sur 7 jours
export async function Courbe90View({ supabase, params, base }: ViewProps) {
  const rows = await dailyCounts(supabase, 90);
  if (!rows) return <Failed />;
  const { data: tps, error } = await supabase.from("topics").select("slug, name").is("archived_at", null).order("position");
  if (error) return <Failed />;
  const { data: cs, error: ce } = await supabase.from("categories").select("slug, name").eq("active", true).order("position");
  if (ce) return <Failed />;
  const topics = (tps ?? []) as { slug: string; name: string }[];
  const themes = (cs ?? []) as { slug: string; name: string }[];
  // Un thème et un sujet peuvent porter le même nom court : le lien d'un thème est préfixé
  const choices = [...topics.map((t) => ({ ...t, dim: "topic" as const, param: t.slug })), ...themes.map((t) => ({ ...t, dim: "category" as const, param: `theme-${t.slug}` }))];
  if (!choices.length) return <Empty>Aucun sujet suivi ni thème à suivre.</Empty>;
  const asked = params.sujet ?? suivisOf(base)[0];
  const sel = choices.find((c) => c.param === asked) ?? choices[0];
  const days = lastDays(90);
  const val = new Map(rows.filter((r) => r.dimension === sel.dim && r.key === sel.slug).map((r) => [r.day, r.n]));
  const series = days.map((d) => (d < START_DAY ? null : val.get(d) ?? 0));
  const avg = series.map((_, i) => {
    const win = series.slice(Math.max(0, i - 6), i + 1).filter((x): x is number => x != null);
    return win.length >= 3 ? win.reduce((s, x) => s + x, 0) / win.length : null;
  });
  const W = 720;
  const HT = 200;
  const max = Math.max(1, ...series.map((x) => x ?? 0));
  const bw = W / days.length;
  const y = (n: number) => HT - 18 - (n / max) * (HT - 36);
  const path = avg
    .map((v, i) => (v == null ? null : `${i * bw + bw / 2},${y(v)}`))
    .reduce<string[]>((acc, p, i) => (p ? [...acc, `${acc.length && avg[i - 1] != null ? "L" : "M"}${p}`] : acc), [])
    .join(" ");
  const sum = (a: (number | null)[]) => a.reduce<number>((s, x) => s + (x ?? 0), 0);
  const last7 = sum(series.slice(-7));
  const prev7 = sum(series.slice(-14, -7));
  const observed = series.filter((x) => x != null).length;
  // Comparaison seulement si les 14 derniers jours sont tous collectés
  const comparable = series.slice(-14).every((x) => x != null);
  const have = collectedDays();
  const firstIdx = days.findIndex((d) => d >= START_DAY);
  return (
    <div className="flex flex-col gap-5">
      {have < 90 && <Waiting have={have} need={90} unit="jour" when={`le ${readyOn(90)}`} />}
      <nav aria-label="Sujet ou thème" className="flex flex-wrap gap-1.5">
        {choices.map((c) => (
          <Link key={`${c.dim}:${c.slug}`} href={viewHref(base, "courbe-90-jours", { sujet: c.param })} aria-current={c === sel ? "true" : undefined} className={chip(c === sel)}>
            {c.dim === "category" && <Dot slug={c.slug} />}
            {c.name}
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        {sel.dim === "topic" ? "Sujet suivi" : "Thème"} « {sel.name} » : {plural(last7, "news")} ces 7 derniers jours
        {comparable ? `, contre ${prev7} les 7 jours d'avant` : ""}, sur {plural(observed, "jour")} observés. Barres : chaque jour ; ligne : moyenne sur 7 jours.
      </p>
      <svg viewBox={`0 0 ${W} ${HT}`} role="img" aria-label={`Nombre de news par jour sur 90 jours, ${sel.name}`} className="w-full">
        {firstIdx > 0 && (
          <g>
            <rect x="0" y="0" width={firstIdx * bw} height={HT - 18} fill="var(--color-line)" opacity="0.35" />
            <text x={Math.min(firstIdx * bw - 6, W - 6)} y="16" fontSize="11" textAnchor="end" fill="var(--color-subtle)">
              avant la collecte
            </text>
          </g>
        )}
        {series.map((v, i) =>
          v ? <rect key={days[i]} x={i * bw + 0.5} y={y(v)} width={Math.max(1, bw - 1)} height={HT - 18 - y(v)} fill={sel.dim === "category" ? colorOf(sel.slug) : "var(--color-accent)"} opacity="0.45" /> : null,
        )}
        {path && <path d={path} fill="none" stroke={sel.dim === "category" ? colorOf(sel.slug) : "var(--color-accent)"} strokeWidth="2" />}
        <line x1="0" y1={HT - 18} x2={W} y2={HT - 18} stroke="var(--color-line-strong)" />
        {[0, 30, 60, 89].map((i) => (
          <text key={i} x={Math.min(Math.max(i * bw, 20), W - 20)} y={HT - 4} fontSize="11" textAnchor="middle" fill="var(--color-subtle)">
            {shortDay(days[i] ?? days[days.length - 1])}
          </text>
        ))}
        <text x="4" y={y(max) + 4} fontSize="11" fill="var(--color-subtle)">
          {max}
        </text>
      </svg>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Voir les chiffres jour par jour</summary>
        <table className="mt-2 w-full border-collapse text-xs">
          <thead>
            <tr className="text-left text-subtle">
              <th scope="col" className="py-1 font-normal">
                Jour
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                News
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Moyenne 7 jours
              </th>
            </tr>
          </thead>
          <tbody>
            {days
              .map((day, i) => ({ day, v: series[i], a: avg[i] }))
              .filter((x) => x.v != null)
              .reverse()
              .map((x) => (
                <tr key={x.day} className="border-t border-line">
                  <td className="py-1 text-body">{shortDay(x.day)}</td>
                  <td className="py-1 text-right tabular-nums text-body">{x.v}</td>
                  <td className="py-1 text-right tabular-nums text-muted">{x.a == null ? "–" : x.a.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</td>
                </tr>
              ))}
          </tbody>
        </table>
        {firstIdx > 0 && <p className="m-0 mt-1 text-xs text-subtle">Les jours d&apos;avant le 27 novembre ne sont pas collectés et ne figurent pas.</p>}
      </details>
      <Note>Jours en heure locale. Les news sont gardées 90 jours : la courbe glisse avec le temps. La période choisie plus haut ne s&apos;applique pas ici.</Note>
    </div>
  );
}

// ───────────── Mots qui montent ─────────────

const weekOf = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

// Les mots des titres dont la part grimpe depuis 8 semaines
export async function MotsQuiMontentView({ supabase }: ViewProps) {
  const [{ data, error }, daily] = await Promise.all([
    fetchPaged<{ week_start: string; word: string; n: number }>((from, to) => supabase.rpc("title_word_weeks", { p_weeks: 8 }).order("week_start").order("word").range(from, to), 200000),
    dailyCounts(supabase, 60),
  ]);
  if (error || !daily) return <Failed />;
  const startWeek = weekOf(START_DAY);
  const weeks: string[] = [];
  for (let i = 7; i >= 0; i--) weeks.push(weekOf(dayOf(Date.now() - i * 7 * D)));
  const live = weeks.filter((w) => w >= startWeek);
  const totals = new Map<string, number>();
  for (const r of daily) if (r.dimension === "total" && r.day >= START_DAY) totals.set(weekOf(r.day), (totals.get(weekOf(r.day)) ?? 0) + r.n);
  // Mots vides et noms d'acteurs écartés, comme dans les autres vues de mots
  const by = new Map<string, Map<string, number>>();
  for (const r of data) {
    if (r.week_start < startWeek || !wordsOf({ title_fr: r.word } as ViewRow).has(r.word)) continue;
    let m = by.get(r.word);
    if (!m) by.set(r.word, (m = new Map()));
    m.set(r.week_start, r.n);
  }
  const share = (w: string, week: string) => (totals.get(week) ? (by.get(w)?.get(week) ?? 0) / totals.get(week)! : 0);
  const recent = live.slice(-2);
  const before = live.slice(0, -2).length ? live.slice(0, -2) : live.slice(0, -1);
  const recentWeeks = before.length === live.length - 1 ? live.slice(-1) : recent;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const list = [...by.keys()]
    .map((w) => {
      const now = mean(recentWeeks.map((k) => share(w, k)));
      const was = mean(before.map((k) => share(w, k)));
      const count = recentWeeks.reduce((s, k) => s + (by.get(w)?.get(k) ?? 0), 0);
      return { w, now, was, count, lift: (now + 0.002) / (was + 0.002) };
    })
    .filter((x) => x.count >= 4 && x.now > x.was)
    .sort((a, b) => b.lift - a.lift || b.count - a.count)
    .slice(0, 25);
  const fresh = list.filter((x) => x.was === 0);
  const rising = list.filter((x) => x.was > 0);
  const Spark = ({ w }: { w: string }) => {
    const vals = weeks.map((k) => (k < startWeek ? null : share(w, k)));
    const mx = Math.max(0.0001, ...vals.map((v) => v ?? 0));
    return (
      <svg viewBox="0 0 80 20" className="h-5 w-20 shrink-0" aria-hidden="true">
        {vals.map((v, i) => (v == null ? <rect key={i} x={i * 10 + 1} y="18" width="8" height="1" fill="var(--color-line)" /> : <rect key={i} x={i * 10 + 1} y={20 - Math.max(1, (v / mx) * 20)} width="8" height={Math.max(1, (v / mx) * 20)} fill="var(--color-accent)" opacity={i === weeks.length - 1 ? 1 : 0.55} />))}
      </svg>
    );
  };
  const Block = ({ label, items }: { label: string; items: typeof list }) => (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 font-sans text-base font-semibold">{label}</h2>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {items.map((x) => (
            <li key={x.w} className="flex items-center gap-3 border-b border-line py-1.5 last:border-b-0">
              <Spark w={x.w} />
              <span className="min-w-0 flex-1 text-body">{x.w}</span>
              <span className="text-xs tabular-nums text-subtle">
                {plural(x.count, "news")}
                {x.was > 0 ? ` · part ×${(x.now / x.was).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Note>Aucun pour l&apos;instant.</Note>
      )}
    </section>
  );
  const weeksHave = live.length;
  return (
    <div className="flex flex-col gap-6">
      {weeksHave < 8 && <Waiting have={weeksHave} need={8} unit="semaine" when={`vers le ${readyOn(56)}`} />}
      {live.length < 2 ? (
        <Empty>Il faut au moins deux semaines de titres pour voir un mot monter.</Empty>
      ) : (
        <>
          <p className="m-0 text-sm text-muted">
            Mots des titres français dont la part grimpe : la ou les dernières semaines comparées aux précédentes, en part des news de la semaine (une semaine chargée ne fait pas monter tous les mots). Chaque barre est une semaine, la dernière est en cours.
          </p>
          <Block label="Ils montent" items={rising} />
          <Block label="Ils apparaissent" items={fresh} />
        </>
      )}
      <Note>Semaines du lundi au dimanche, heure locale. Mots de 5 lettres ou plus, sans les mots courants ni les noms d&apos;acteurs. La période et le thème choisis plus haut ne s&apos;appliquent pas ici.</Note>
    </div>
  );
}

// ───────────── Sujets jumeaux ─────────────

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

// Les thèmes et sujets suivis qui montent et descendent ensemble, jour après jour
export async function SujetsJumeauxView({ supabase }: ViewProps) {
  const rows = await dailyCounts(supabase, 56);
  if (!rows) return <Failed />;
  const today = dayOf(Date.now());
  // Jours entiers seulement : aujourd'hui est partiel
  const MIN_DAYS = 14;
  const total = new Map(rows.filter((r) => r.dimension === "total").map((r) => [r.day, r.n]));
  // Un jour sans aucune news (collecte arrêtée) ajouterait un zéro partout et fausserait la corrélation
  const days = lastDays(57).filter((d) => d >= START_DAY && d < today && (total.get(d) ?? 0) > 0);
  const series = new Map<string, { label: string; slug: string | null; n: Map<string, number> }>();
  for (const r of rows) {
    if (r.dimension === "total") continue;
    const k = `${r.dimension}:${r.key}`;
    let s = series.get(k);
    if (!s) series.set(k, (s = { label: r.dimension === "topic" ? `Sujet : ${r.label}` : r.label, slug: r.dimension === "category" ? r.key : null, n: new Map() }));
    s.n.set(r.day, r.n);
  }
  // Part de la journée plutôt que nombre brut : sinon tout monte ensemble les jours chargés
  const shares = [...series.entries()]
    .map(([k, s]) => ({ k, ...s, v: days.map((d) => (total.get(d) ? (s.n.get(d) ?? 0) / total.get(d)! : 0)), sum: days.reduce((x, d) => x + (s.n.get(d) ?? 0), 0) }))
    .filter((s) => s.sum >= 10);
  const pairs: { a: (typeof shares)[number]; b: (typeof shares)[number]; r: number }[] = [];
  if (days.length >= 5)
    for (let i = 0; i < shares.length; i++) for (let j = i + 1; j < shares.length; j++) pairs.push({ a: shares[i], b: shares[j], r: pearson(shares[i].v, shares[j].v) });
  const twins = pairs.filter((p) => p.r >= 0.4).sort((x, y) => y.r - x.r).slice(0, 10);
  const opposite = pairs.filter((p) => p.r <= -0.4).sort((x, y) => x.r - y.r).slice(0, 6);
  const Pair = ({ p }: { p: (typeof pairs)[number] }) => {
    const W = 120;
    const line = (v: number[]) => {
      const mx = Math.max(0.0001, ...v);
      return v.map((x, i) => `${i ? "L" : "M"}${(i / Math.max(1, v.length - 1)) * W},${22 - (x / mx) * 20}`).join(" ");
    };
    return (
      <li className="flex items-center gap-3 border-b border-line py-2 last:border-b-0">
        <svg viewBox={`0 0 ${W} 24`} className="h-6 w-28 shrink-0" aria-hidden="true">
          <path d={line(p.a.v)} fill="none" stroke={p.a.slug ? colorOf(p.a.slug) : "var(--color-accent)"} strokeWidth="1.5" />
          <path d={line(p.b.v)} fill="none" stroke={p.b.slug ? colorOf(p.b.slug) : "var(--color-fg)"} strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
        <span className="min-w-0 flex-1 text-sm text-body">
          {p.a.label} <span className="text-subtle">et</span> {p.b.label}
        </span>
        <span className="text-xs tabular-nums text-subtle">{p.r.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}</span>
      </li>
    );
  };
  return (
    <div className="flex flex-col gap-6">
      {days.length < 56 && <Waiting have={days.length} need={56} unit="jour" when={`vers le ${readyOn(57)}`} />}
      {days.length < MIN_DAYS ? (
        <Empty>
          Il faut au moins {MIN_DAYS} jours entiers pour qu&apos;un lien entre deux sujets veuille dire quelque chose ({plural(days.length, "jour")} pour l&apos;instant). Premiers résultats, à prendre avec prudence, vers le {readyOn(MIN_DAYS + 1)}.
        </Empty>
      ) : (
        <>
          <p className="m-0 text-sm text-muted">
            Sur {plural(days.length, "jour")}, la part de chaque thème et sujet suivi dans les news du jour, comparée deux à deux (corrélation de −1 à 1). Proche de 1 : ils montent et descendent ensemble.
            {days.length < 56 ? " Résultats provisoires tant que les 8 semaines ne sont pas atteintes." : ""}
          </p>
          <section className="flex flex-col gap-2">
            <h2 className="m-0 font-sans text-base font-semibold">Jumeaux</h2>
            {twins.length ? <ul className="m-0 flex list-none flex-col p-0">{twins.map((p) => <Pair key={`${p.a.k}|${p.b.k}`} p={p} />)}</ul> : <Note>Aucun couple net pour l&apos;instant.</Note>}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="m-0 font-sans text-base font-semibold">En bascule (l&apos;un monte quand l&apos;autre baisse)</h2>
            {opposite.length ? <ul className="m-0 flex list-none flex-col p-0">{opposite.map((p) => <Pair key={`${p.a.k}|${p.b.k}`} p={p} />)}</ul> : <Note>Aucun couple net pour l&apos;instant.</Note>}
          </section>
        </>
      )}
      <Note>Jours en heure locale ; seuls les thèmes et sujets avec au moins 10 news sur la fenêtre comptent. Corrélation ne veut pas dire cause. La période et le thème choisis plus haut ne s&apos;appliquent pas ici.</Note>
    </div>
  );
}

// ───────────── Hors habitude ─────────────

/** Part sous laquelle un thème est inhabituel pour une rédaction, et taille minimale de son historique */
const RARE = 0.05;
const MIN_HABIT = 20;

// Les news couvertes par une rédaction qui ne parle presque jamais de ce thème
export async function HorsHabitudeView({ supabase, rows, cats, scope, base }: ViewProps) {
  const since = sinceOf(base);
  const habitFrom = Math.max(COLLECT_START, since - 56 * D);
  const habitDays = Math.max(0, Math.floor((since - habitFrom) / D));
  if (habitDays < 1)
    return (
      <div className="flex flex-col gap-5">
        <Waiting have={0} need={28} unit="jour" when={`vers le ${readyOn(29)}`} />
        <Empty>La période choisie commence avant la collecte : il n&apos;y a pas encore d&apos;habitudes à comparer. Choisis une période plus courte.</Empty>
      </div>
    );
  const [{ data, error }, d] = await Promise.all([
    supabase.rpc("publisher_theme_counts", { p_from: new Date(habitFrom).toISOString(), p_to: new Date(since).toISOString() }),
    pressData(supabase, rows),
  ]);
  if (error || !Array.isArray(data) || d.error) return <Failed />;
  const habit = new Map<string, { total: number; by: Map<string, number> }>();
  for (const r of data as { key: string; category: string; n: number }[]) {
    let h = habit.get(r.key);
    if (!h) habit.set(r.key, (h = { total: 0, by: new Map() }));
    h.total += r.n;
    h.by.set(r.category, (h.by.get(r.category) ?? 0) + r.n);
  }
  const catName = new Map(cats.map((c) => [c.slug, c.name]));
  const found = [...d.rowsById.values()]
    .filter((r) => r.category && r.title_fr)
    .map((r) => {
      const seen = new Set<string>();
      const odd: { name: string; share: number; total: number }[] = [];
      for (const p of d.press.get(r.id) ?? []) {
        if (seen.has(p.key)) continue;
        seen.add(p.key);
        const h = habit.get(p.key);
        if (!h || h.total < MIN_HABIT) continue;
        const share = (h.by.get(r.category!) ?? 0) / h.total;
        if (share < RARE) odd.push({ name: p.name, share, total: h.total });
      }
      return { r, odd };
    })
    .filter((x) => x.odd.length)
    .sort((a, b) => b.odd.length - a.odd.length || byImportance(a.r, b.r));
  const eligible = [...habit.values()].filter((h) => h.total >= MIN_HABIT).length;
  return (
    <div className="flex flex-col gap-5">
      {habitDays < 28 && <Waiting have={habitDays} need={28} unit="jour" when={`vers le ${readyOn(28 + 1)}`} />}
      <p className="m-0 text-sm text-muted">
        Les news {scope} reprises par une rédaction qui ne parle presque jamais de ce thème (moins de {Math.round(RARE * 100)} % de ses news, sur ses {plural(habitDays, "jour")} d&apos;avant la période). {plural(eligible, "rédaction")} ont assez d&apos;historique pour juger (au moins {MIN_HABIT} news).
      </p>
      {d.read < rows.length && <Note>Examen limité aux {d.read} news les plus importantes, sur {rows.length}.</Note>}
      {!eligible ? (
        <Empty>Aucune rédaction n&apos;a encore {MIN_HABIT} news d&apos;historique avant la période : impossible de dire ce qui détonne pour l&apos;instant.</Empty>
      ) : !found.length ? (
        <Empty>Rien ne détonne {scope}{d.read < rows.length ? ` parmi les ${d.read} news examinées` : ""}.</Empty>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {found.slice(0, 30).map(({ r, odd }) => (
            <li key={r.id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
              <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 text-body [overflow-wrap:anywhere] hover:text-fg">
                <Dot slug={r.category} />
                {title(r)}
              </Link>
              <span className="pl-4 text-xs text-subtle">
                {odd
                  .slice(0, 3)
                  .map((o) => `${o.name} (${catName.get(r.category!) ?? r.category} : ${Math.round(o.share * 100)} % de ses ${o.total} news)`)
                  .join(" · ")}
                {odd.length > 3 ? ` et ${odd.length - 3} autres` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Note>Habitudes calculées sur les 8 semaines qui précèdent la période, dans la limite de la collecte (depuis le 27 novembre).</Note>
    </div>
  );
}
