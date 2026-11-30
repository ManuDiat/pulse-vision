/**
 * Vues du lot 20 : reprises et temps (galeries 2, 3 et 4). Composants serveur, aucune donnée nouvelle :
 * heures de publication par rédaction (articles, mentions), langue et type des sources, dates des news.
 * On ne sait pas qui a repris qui : l'ordre affiché est l'ordre d'arrivée.
 */
import { fillShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge } from "@/components/Magnitude";
import { sourceData, type Pub } from "@/components/ViewsSources";
import { dayLabel, dayOf, dur, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const D = 24 * H;
const TZ = "Asia/Dubai";
const COLLECT_START = Date.parse("2026-11-27T00:00:00+04:00");
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const hm = (ms: number) => new Date(ms).toLocaleString("fr-FR", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit" });
const after = (ms: number) => (ms <= 0 ? "en même temps" : ms < 60_000 ? "moins d'une minute après" : ms < H ? `+${Math.min(59, Math.round(ms / 60_000))} min` : `+${dur(ms)}`);
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);

/** Choix d'une news parmi les plus reprises ; la news demandée reste affichée même hors de la liste */
function NewsPicker({ list, cur, href, label }: { list: ViewRow[]; cur: ViewRow; href: (id: number) => string; label: string }) {
  const shown = list.slice(0, 10);
  if (!shown.includes(cur)) shown.unshift(cur);
  return (
    <details className="rounded-xl border border-line px-3 py-2">
      <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">{label}</summary>
      <ul className="m-0 flex list-none flex-col p-0 pt-1">
        {shown.map((r) => (
          <li key={r.id}>
            <Link href={href(r.id)} aria-current={r.id === cur.id ? "true" : undefined} className={`flex min-h-10 items-baseline gap-2 py-1 text-sm [overflow-wrap:anywhere] ${r.id === cur.id ? "font-semibold text-fg" : "text-muted hover:text-fg"}`}>
              <Dot slug={r.category} />
              {title(r)}
              <span className="shrink-0 text-xs font-normal text-subtle">({r.editors})</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
/** Reprises datées d'une news, dédoublonnées par rédaction (déjà fait par sourceData), de la plus ancienne à la plus récente */
const datedPubs = (ps: Pub[] | undefined) => (ps ?? []).filter((p) => p.dated);

// G3 11. Escalier des reprises : une marche par nouvelle rédaction, à son heure exacte
export async function EscalierView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return <Failed />;
  const ranked = [...d.rowsById.values()].filter((r) => datedPubs(d.byCluster.get(r.id)).length >= 2).sort((a, b) => datedPubs(d.byCluster.get(b.id)).length - datedPubs(d.byCluster.get(a.id)).length || byImportance(a, b));
  if (!ranked.length) return <Empty>Aucune news {scope} n&apos;a encore été reprise par deux rédactions avec une heure de publication.</Empty>;
  const asked = params.news ? Number(params.news) : null;
  const cur = ranked.find((r) => r.id === asked) ?? ranked[0];
  const ps = datedPubs(d.byCluster.get(cur.id));
  const t0 = ps[0].published;
  const observed = ps[ps.length - 1].published - t0;
  // L'axe couvre au moins une heure ; la durée annoncée est celle réellement observée
  const span = Math.max(H, observed);
  const W = 640;
  const HT = 220;
  const x = (ms: number) => 40 + ((ms - t0) / span) * (W - 60);
  const y = (n: number) => HT - 24 - (n / ps.length) * (HT - 44);
  let path = `M ${x(t0)} ${y(0)}`;
  ps.forEach((p, i) => {
    path += ` H ${x(p.published).toFixed(1)} V ${y(i + 1).toFixed(1)}`;
  });
  path += ` H ${W - 20}`;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Chaque marche est une rédaction de plus qui publie la news, à l&apos;heure de publication de son flux (heure locale). Seules les reprises datées comptent ; on ne sait pas qui a repris qui.
        {asked != null && cur.id !== asked ? " La news demandée n'a pas assez de reprises datées : voici la plus reprise." : ""}
      </p>
      <NewsPicker list={ranked} cur={cur} href={(id) => viewHref(base, "escalier", { news: id })} label={`Choisir une autre news (${ranked.length} news reprises par au moins deux rédactions, les 10 plus reprises proposées)`} />
      <h2 className="m-0 font-serif text-xl font-bold [overflow-wrap:anywhere]">
        <Link href={loupe(base, cur.id)} className="hover:text-accent">
          {title(cur)}
        </Link>
      </h2>
      <figure className="m-0 flex flex-col gap-2">
        <svg viewBox={`0 0 ${W} ${HT}`} role="img" aria-label={`${ps.length} rédactions en ${observed < 60_000 ? "moins d'une minute" : dur(observed)}`} className="w-full max-w-3xl">
          <line x1="40" y1={HT - 24} x2={W - 20} y2={HT - 24} stroke="var(--color-line-strong)" />
          <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
          {ps.map((p, i) => (
            <circle key={p.slug} cx={x(p.published)} cy={y(i + 1)} r="3" fill="var(--color-accent)" />
          ))}
          <text x="40" y={HT - 8} fontSize="11" fill="var(--color-subtle)">
            {hm(t0)}
          </text>
          <text x={W - 20} y={HT - 8} fontSize="11" textAnchor="end" fill="var(--color-subtle)">
            {after(span)}
          </text>
          <text x="34" y={y(ps.length) + 4} fontSize="11" textAnchor="end" fill="var(--color-subtle)">
            {ps.length}
          </text>
        </svg>
        <figcaption className="text-xs text-subtle">
          {plural(ps.length, "rédaction")} en {observed < 60_000 ? "moins d'une minute" : dur(observed)}.
        </figcaption>
      </figure>
      <ol className="m-0 flex list-none flex-col p-0">
        {ps.map((p, i) => (
          <li key={p.slug} className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 text-sm last:border-b-0">
            <span className="min-w-0 text-body">
              <span className="mr-2 tabular-nums text-subtle">{i + 1}</span>
              {p.editor}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-subtle">{i ? after(p.published - t0) : hm(p.published)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// G3 26. Arbre des reprises : la première rédaction, puis les vagues qui ont suivi
const WAVES: [number, string][] = [
  [H, "dans l'heure"],
  [3 * H, "entre 1 et 3 h"],
  [6 * H, "entre 3 et 6 h"],
  [D, "entre 6 et 24 h"],
  [Infinity, "à partir de 24 h"],
];
export async function ArbreReprisesView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return <Failed />;
  const ranked = [...d.rowsById.values()].filter((r) => datedPubs(d.byCluster.get(r.id)).length >= 2).sort((a, b) => datedPubs(d.byCluster.get(b.id)).length - datedPubs(d.byCluster.get(a.id)).length || byImportance(a, b));
  if (!ranked.length) return <Empty>Aucune news {scope} n&apos;a encore été reprise par deux rédactions avec une heure de publication.</Empty>;
  const asked = params.news ? Number(params.news) : null;
  const cur = ranked.find((r) => r.id === asked) ?? ranked[0];
  const ps = datedPubs(d.byCluster.get(cur.id));
  const root = ps[0];
  // Toutes les rédactions à la même heure minimale forment l'origine
  const roots = ps.filter((p) => p.published === root.published);
  const waves = WAVES.map(([max, label], i) => ({ label, list: ps.slice(roots.length).filter((p) => p.published - root.published < max && (i === 0 || p.published - root.published >= WAVES[i - 1][0])) })).filter((w) => w.list.length);
  const undated = (d.byCluster.get(cur.id) ?? []).filter((p) => !p.dated);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        L&apos;arbre part de la première publication datée que Pulse a observée, puis se ramifie par vagues selon le délai. Pulse ne sait pas qui a repris qui : les branches regroupent par heure d&apos;arrivée, pas
        par filiation.
        {asked != null && cur.id !== asked ? " La news demandée n'a pas assez de reprises datées : voici la plus reprise." : ""}
      </p>
      <NewsPicker list={ranked} cur={cur} href={(id) => viewHref(base, "arbre-reprises", { news: id })} label={`Choisir une autre news (${ranked.length})`} />
      <h2 className="m-0 font-serif text-xl font-bold [overflow-wrap:anywhere]">
        <Link href={loupe(base, cur.id)} className="hover:text-accent">
          {title(cur)}
        </Link>
      </h2>
      <div className="flex flex-col gap-0">
        <p className="m-0 inline-flex w-fit items-baseline gap-2 rounded-lg border border-accent/50 bg-accent-soft px-3 py-2 text-sm font-semibold text-accent-fg">
          {roots.map((p) => p.editor).join(", ")} <span className="text-xs font-normal">{hm(root.published)}</span>
        </p>
        <ul className="m-0 ml-4 flex list-none flex-col border-l border-line-strong p-0 pl-4">
          {waves.map((w) => (
            <li key={w.label} className="relative pt-4">
              <span aria-hidden="true" className="absolute -left-4 top-[1.6rem] h-px w-3 bg-line-strong" />
              <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
                {w.label} ({w.list.length})
              </h3>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 pt-1.5">
                {w.list.map((p) => (
                  <li key={p.slug} className="rounded-lg border border-line px-2 py-1 text-sm text-body">
                    {p.editor} <span className="text-xs tabular-nums text-subtle">{after(p.published - root.published)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
      {undated.length > 0 && <p className="m-0 text-xs text-subtle">Sans heure de publication, donc hors de l&apos;arbre : {undated.map((p) => p.editor).join(", ")}.</p>}
    </div>
  );
}

// G3 56. Une ligne, une courbe : chaque news avec la courbe de ses reprises sur 24 h
export async function LigneCourbeView({ supabase, rows, scope, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return <Failed />;
  const now = Date.now();
  const list = [...d.rowsById.values()]
    .map((r) => {
      const ps = datedPubs(d.byCluster.get(r.id));
      const t0 = ps[0]?.published ?? 0;
      return { r, ps, in24: ps.filter((p) => p.published - t0 <= D) };
    })
    .filter((x) => x.in24.length >= 2)
    .sort((a, b) => b.in24.length - a.in24.length || byImportance(a.r, b.r))
    .slice(0, 25);
  if (!list.length) return <Empty>Aucune news {scope} n&apos;a encore été reprise par deux rédactions avec une heure de publication.</Empty>;
  const max = Math.max(...list.map((x) => x.in24.length));
  const W = 160;
  const HT = 32;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les {list.length} news {scope} les plus reprises dans leurs 24 premières heures. La courbe compte les rédactions (publications datées) depuis la première publication ; elle monte vite pour une news
        qui part d&apos;un coup, lentement pour une news qui se diffuse, et s&apos;arrête à maintenant si les 24 h ne sont pas écoulées (« en cours »). « 2e » donne le délai de la deuxième rédaction. Même
        échelle pour toutes ({max} rédactions en haut).
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.map(({ r, ps, in24 }) => {
          const t0 = ps[0].published;
          // Le trait s'arrête à maintenant si les 24 h ne sont pas encore écoulées
          const end = Math.min(D, now - t0);
          const ongoing = end < D;
          let path = `M 0 ${HT}`;
          in24.forEach((p, i) => {
            path += ` H ${(((p.published - t0) / D) * W).toFixed(1)} V ${(HT - ((i + 1) / max) * HT).toFixed(1)}`;
          });
          path += ` H ${((end / D) * W).toFixed(1)}`;
          const second = in24[1].published - t0;
          return (
            <li key={r.id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                <Dot slug={r.category} />
                {title(r)}
              </Link>
              <span className="flex shrink-0 items-center gap-2">
                <svg viewBox={`0 0 ${W} ${HT}`} width={W} height={HT} aria-hidden="true">
                  <line x1="0" y1={HT - 0.5} x2={W} y2={HT - 0.5} stroke="var(--color-line)" />
                  <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth="1.5" />
                </svg>
                <span className="w-36 text-xs tabular-nums text-subtle">
                  {in24.length} en {ongoing ? "cours" : "24 h"}, 2e {after(second)}
                  {ps.length > in24.length ? `, ${ps.length} en tout` : ""}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// G2. Accélérations : quelle affaire prend ou perd de la vitesse ? (reprises de la 2e moitié de la période contre la 1re)
export async function AccelerationsView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  const hours = periodHours(base);
  if (hours < 6) return <Empty>Choisis une période d&apos;au moins 6 heures : il faut deux moitiés à comparer.</Empty>;
  const d = await sourceData(supabase, rows);
  if (d.error) return <Failed />;
  const now = Date.now();
  const mid = now - (hours * H) / 2;
  const start = now - hours * H;
  const groups = new Map<string, { key: string; label: string; href: string; first: number; second: number; cat: string | null }>();
  for (const r of d.rowsById.values()) {
    const key = r.dossier_id != null ? `d${r.dossier_id}` : `n${r.id}`;
    const g = groups.get(key) ?? {
      key,
      label: r.dossier_id != null ? dossiers.get(r.dossier_id) ?? title(r) : title(r),
      href: r.dossier_id != null ? viewHref(base, "loupe", { dossier: r.dossier_id }) : loupe(base, r.id),
      first: 0,
      second: 0,
      cat: r.category,
    };
    for (const p of datedPubs(d.byCluster.get(r.id))) {
      if (p.published < start || p.published > now) continue;
      if (p.published < mid) g.first++;
      else g.second++;
    }
    groups.set(key, g);
  }
  const all = [...groups.values()].filter((g) => g.first + g.second >= 4);
  const up = all.filter((g) => g.second > g.first).sort((a, b) => b.second - b.first - (a.second - a.first)).slice(0, 12);
  const down = all.filter((g) => g.second < g.first).sort((a, b) => b.first - b.second - (a.first - a.second)).slice(0, 12);
  if (!all.length) return <Empty>Pas assez de reprises datées {scope} pour mesurer une accélération (4 au moins par affaire).</Empty>;
  if (!up.length && !down.length) return <Empty>Les affaires retenues ont autant de reprises dans les deux moitiés de la période.</Empty>;
  const incomplete = start < COLLECT_START;
  const half = dur((hours * H) / 2);
  const Block = ({ label, list }: { label: string; list: typeof all }) => (
    <section className="flex min-w-0 flex-col gap-2" aria-label={label}>
      <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">{label}</h2>
      {!list.length ? (
        <p className="m-0 text-sm text-muted">Aucune.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.map((g) => (
            <li key={g.key} className="flex items-baseline justify-between gap-3 border-b border-line py-2 last:border-b-0">
              <Link href={g.href} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                <Dot slug={g.cat} />
                {g.label}
              </Link>
              <span className="shrink-0 text-xs tabular-nums text-subtle">
                {g.first} puis {g.second}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque affaire (dossier, ou news seule) {scope}, les publications datées des rédactions (une par rédaction et par news) pendant la première moitié de la période ({half}) puis pendant la seconde,
        la plus récente. Au moins 4 publications par affaire ; classement par écart.
        {incomplete ? " Attention : la collecte a commencé le 27/11, la première moitié est incomplète et les hausses sont gonflées." : ""}
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        <Block label="Prennent de la vitesse" list={up} />
        <Block label="Ralentissent" list={down} />
      </div>
    </div>
  );
}

// G3 37. Deux rives : presse française à gauche, presse anglophone à droite, au centre ce qui traverse
// La langue n'est déclarée que pour les sources étrangères : pour les autres (français ou anglais), on la déduit du titre de chaque article
const FR_WORDS = new Set(["le", "la", "les", "de", "l", "d", "à", "en", "ou", "il", "elle", "comme", "comment", "quand", "des", "du", "une", "un", "et", "pour", "avec", "dans", "sur", "est", "son", "sa", "ses", "au", "aux", "qui", "que", "pas", "plus", "par", "ce", "cette", "nouvelle", "nouveau"]);
const EN_WORDS = new Set(["the", "of", "and", "to", "for", "with", "in", "on", "is", "its", "an", "new", "how", "why", "what", "from", "by", "at", "as", "after", "says", "will", "can"]);
function titleLang(t: string): "fr" | "en" | null {
  const low = t.toLowerCase().replace(/[’‘]/g, "'");
  const ws = low.split(/[^a-zàâçéèêëîïôûùüÿœ']+/).filter(Boolean);
  let fr = 0;
  let en = 0;
  for (const w of ws) {
    if (FR_WORDS.has(w) || /^[ldjnsc]'/.test(w)) fr++;
    if (EN_WORDS.has(w)) en++;
  }
  // Il faut deux indices d'écart, sauf titre sans aucun mot-outil où un accent français suffit
  if (fr - en >= 2 || (fr === 1 && en === 0)) return "fr";
  if (en - fr >= 2 || (en === 1 && fr === 0)) return "en";
  if (!fr && !en && /[àâçéèêîïôûùœ]/.test(low)) return "fr";
  return null;
}
const normLang = (l: string | null) => {
  const v = (l ?? "").trim().toLowerCase();
  return v.startsWith("fr") ? "fr" : v.startsWith("en") ? "en" : null;
};
async function langOfSources(supabase: ViewProps["supabase"]) {
  const { data, error } = await fetchPaged<{ id: number; name: string; lang: string | null; kind: string }>((from, to) => supabase.from("sources").select("id, name, lang, kind").order("id").range(from, to));
  return { data, error };
}
export async function DeuxRivesView({ supabase, rows, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 2500);
  const { data: sources, error } = await langOfSources(supabase);
  if (error) return <Failed />;
  const src = new Map(sources.map((s) => [s.id, s]));
  const sides = new Map<number, { fr: number; en: number }>();
  for (const part of chunks(top.map((r) => r.id))) {
    const { data, error: e2 } = await fetchPaged<{ id: number; cluster_id: number; title: string; mentions: { source_id: number }[] | null }>((from, to) =>
      supabase.from("articles").select("id, cluster_id, title, mentions(source_id)").in("cluster_id", part).order("id").range(from, to),
    );
    if (e2) return <Failed />;
    // Un article compte une fois, dans la langue de sa première source de presse classable
    for (const a of data) {
      let l: "fr" | "en" | null = null;
      for (const m of a.mentions ?? []) {
        const so = src.get(m.source_id);
        if (so?.kind !== "rss") continue;
        l = normLang(so.lang) ?? (so.lang ? null : titleLang(a.title));
        if (l) break;
      }
      if (!l) continue;
      const s = sides.get(a.cluster_id) ?? { fr: 0, en: 0 };
      s[l]++;
      sides.set(a.cluster_id, s);
    }
  }
  const pick = (f: (s: { fr: number; en: number }) => boolean) => top.filter((r) => sides.has(r.id) && f(sides.get(r.id)!));
  const fr = pick((s) => s.fr > 0 && s.en === 0);
  const en = pick((s) => s.en > 0 && s.fr === 0);
  const both = pick((s) => s.fr > 0 && s.en > 0);
  if (!fr.length && !en.length && !both.length) return <Empty>Aucun article de presse classé en français ou en anglais {scope}.</Empty>;
  const Col = ({ label, list, note }: { label: string; list: ViewRow[]; note: (r: ViewRow) => string }) => (
    <section className="flex min-w-0 flex-col gap-2" aria-label={label}>
      <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
        {label} ({list.length})
      </h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 12).map((r) => (
          <li key={r.id} className="border-b border-line py-2 last:border-b-0">
            <Link href={loupe(base, r.id)} className="flex flex-col gap-0.5 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
              <span className="flex items-baseline gap-2">
                <Dot slug={r.category} />
                {title(r)}
              </span>
              <span className="pl-4 text-xs text-subtle">{note(r)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {list.length > 12 && <p className="m-0 text-xs text-subtle">Les 12 plus importantes sur {list.length}.</p>}
    </section>
  );
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les news {scope} selon la langue des articles de presse qui les publient : seulement en français, des deux côtés, seulement en anglais. La langue vient de la source quand elle est déclarée, sinon
        des mots du titre de l&apos;article (un titre ambigu n&apos;est pas compté). Les autres langues, X et les discussions ne comptent pas ici.
        {rows.length > top.length ? ` Calcul sur les ${top.length} news les plus importantes, sur ${rows.length}.` : ""}
      </p>
      <div className="grid gap-6 lg:grid-cols-3">
        <Col label="Français seulement" list={fr} note={(r) => plural(sides.get(r.id)!.fr, "article")} />
        <Col label="Français et anglais" list={both} note={(r) => `${sides.get(r.id)!.fr} en français, ${sides.get(r.id)!.en} en anglais`} />
        <Col label="Anglais seulement" list={en} note={(r) => plural(sides.get(r.id)!.en, "article")} />
      </div>
    </div>
  );
}

// G3 27. Flux des sources : des rubans relient les familles de sources aux thèmes
const familyOf = (s: { kind: string; lang: string | null } | undefined, articleTitle: string) =>
  !s ? null : s.kind === "rss" ? ((normLang(s.lang) ?? (s.lang?.trim() ? null : titleLang(articleTitle))) === "fr" ? "Presse française" : !s.lang?.trim() || normLang(s.lang) === "en" ? "Presse anglophone" : "Presse d'autres langues") : s.kind === "x" ? "Comptes X" : s.kind.startsWith("hf") ? "Hugging Face" : "Discussions";
const FAMS = ["Presse française", "Presse anglophone", "Presse d'autres langues", "Comptes X", "Discussions", "Hugging Face"];
export async function FluxSourcesView({ supabase, rows, cats, scope }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 2500);
  const { data: sources, error } = await langOfSources(supabase);
  if (error) return <Failed />;
  const src = new Map(sources.map((s) => [s.id, s]));
  const cat = new Map(top.map((r) => [r.id, r.category ?? ""]));
  const flows = new Map<string, number>();
  for (const part of chunks(top.map((r) => r.id))) {
    const { data, error: e2 } = await fetchPaged<{ cluster_id: number; title: string; mentions: { source_id: number }[] | null }>((from, to) =>
      supabase.from("articles").select("cluster_id, title, mentions(source_id)").in("cluster_id", part).order("id").range(from, to),
    );
    if (e2) return <Failed />;
    for (const a of data)
      for (const m of a.mentions ?? []) {
        const f = familyOf(src.get(m.source_id), a.title);
        if (!f) continue;
        const k = `${f}|${cat.get(a.cluster_id) ?? ""}`;
        flows.set(k, (flows.get(k) ?? 0) + 1);
      }
  }
  const total = [...flows.values()].reduce((s, n) => s + n, 0);
  if (!total) return <Empty>Aucun article {scope}.</Empty>;
  const known = new Set(cats.map((c) => c.slug));
  const extra = [...new Set(top.map((r) => r.category ?? ""))].filter((c) => c && !known.has(c)).map((c) => ({ slug: c, name: c }));
  const themes = [...cats.map((c) => ({ slug: c.slug, name: c.name })), ...extra, { slug: "", name: "Sans thème" }];
  const famTot = FAMS.map((f) => ({ f, n: themes.reduce((s, th) => s + (flows.get(`${f}|${th.slug}`) ?? 0), 0) })).filter((x) => x.n);
  const thTot = themes.map((th) => ({ ...th, n: FAMS.reduce((s, f) => s + (flows.get(`${f}|${th.slug}`) ?? 0), 0) })).filter((x) => x.n);
  const W = 640;
  const GAP = 8;
  const MIN = 16;
  const scale = 340 / total;
  // Chaque bloc garde au moins la hauteur d'une étiquette, pour que les petites familles restent lisibles
  const leftY = new Map<string, number>();
  let yy = 0;
  for (const x of famTot) {
    leftY.set(x.f, yy);
    yy += Math.max(x.n * scale, MIN) + GAP;
  }
  const hl = yy;
  const rightY = new Map<string, number>();
  yy = 0;
  for (const x of thTot) {
    rightY.set(x.slug, yy);
    yy += Math.max(x.n * scale, MIN) + GAP;
  }
  const HT = Math.max(hl, yy);
  const lOff = new Map(leftY);
  const rOff = new Map(rightY);
  const L = 160;
  const R = W - 160;
  const ribbons: React.ReactNode[] = [];
  for (const f of famTot)
    for (const th of thTot) {
      const n = flows.get(`${f.f}|${th.slug}`) ?? 0;
      if (!n) continue;
      const h = n * scale;
      const y1 = lOff.get(f.f)!;
      const y2 = rOff.get(th.slug)!;
      lOff.set(f.f, y1 + h);
      rOff.set(th.slug, y2 + h);
      const m = (L + R) / 2;
      ribbons.push(
        <path
          key={`${f.f}-${th.slug}`}
          d={`M ${L} ${y1} C ${m} ${y1}, ${m} ${y2}, ${R} ${y2} L ${R} ${y2 + h} C ${m} ${y2 + h}, ${m} ${y1 + h}, ${L} ${y1 + h} Z`}
          fill={th.slug ? colorOf(th.slug) : "var(--color-line-strong)"}
          fillOpacity="0.35"
        >
          <title>{`${f.f} vers ${th.name} : ${n} mentions`}</title>
        </path>,
      );
    }
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        D&apos;où viennent les mentions {scope} (un article cité par une source) et vers quels thèmes elles vont : chaque ruban relie une famille de sources à un thème, son épaisseur compte les mentions. La presse sans langue déclarée est
        classée française ou anglophone d&apos;après le titre de l&apos;article (anglophone en cas de doute). Le tableau en dessous donne les mêmes nombres.
        {rows.length > top.length ? ` Calcul sur les ${top.length} news les plus importantes, sur ${rows.length}.` : ""}
      </p>
      <svg viewBox={`0 0 ${W} ${HT}`} role="img" aria-label="Rubans des familles de sources vers les thèmes" className="w-full max-w-3xl">
        {ribbons}
        {famTot.map((x) => (
          <g key={x.f}>
            <rect x={L - 6} y={leftY.get(x.f)} width="6" height={x.n * scale} fill="var(--color-fg)" />
            <text x={L - 10} y={leftY.get(x.f)! + (x.n * scale) / 2 + 4} fontSize="11" textAnchor="end" fill="var(--color-body)">
              {x.f} ({x.n})
            </text>
          </g>
        ))}
        {thTot.map((x) => (
          <g key={x.slug || "none"}>
            <rect x={R} y={rightY.get(x.slug)} width="6" height={x.n * scale} fill={x.slug ? colorOf(x.slug) : "var(--color-line-strong)"} />
            <text x={R + 10} y={rightY.get(x.slug)! + (x.n * scale) / 2 + 4} fontSize="11" fill="var(--color-body)">
              {x.name.length > 20 ? `${x.name.slice(0, 19)}…` : x.name} ({x.n})
            </text>
          </g>
        ))}
      </svg>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <caption className="sr-only">Mentions par famille de sources et par thème</caption>
          <thead>
            <tr className="border-b border-line-strong text-left text-xs text-subtle">
              <th scope="col" className="py-2 pr-3 font-normal">
                Famille
              </th>
              {thTot.map((th) => (
                <th key={th.slug || "none"} scope="col" className="px-2 py-2 text-right font-normal">
                  {th.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {famTot.map((f) => (
              <tr key={f.f} className="border-b border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-body">
                  {f.f}
                </th>
                {thTot.map((th) => (
                  <td key={th.slug || "none"} className="px-2 py-2 text-right tabular-nums text-muted">
                    {flows.get(`${f.f}|${th.slug}`) ?? 0}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// G3 10. Semaine contre semaine : une pente par thème, de la semaine passée à celle-ci
export async function SemaineSemaineView({ supabase, cats }: ViewProps) {
  const now = Date.now();
  const w1 = new Date(now - 7 * D).toISOString();
  const w0 = new Date(now - 14 * D).toISOString();
  const count = async (slug: string, from: string, to?: string) => {
    let q = supabase.from("clusters").select("id", { count: "exact", head: true }).eq("category", slug).gte("first_at", from).gt("source_count", 0).eq("x_only", false).not("scored_at", "is", null);
    if (to) q = q.lt("first_at", to);
    const { count: n, error } = await q;
    return error ? null : n ?? 0;
  };
  const nowIso = new Date(now).toISOString();
  const data = await Promise.all(cats.map(async (c) => ({ c, prev: await count(c.slug, w0, w1), cur: await count(c.slug, w1, nowIso) })));
  if (data.some((x) => x.prev == null || x.cur == null)) return <Failed />;
  const partialPrev = COLLECT_START > now - 14 * D;
  const partialCur = COLLECT_START > now - 7 * D;
  const max = Math.max(1, ...data.flatMap((x) => [x.prev!, x.cur!]));
  const W = 420;
  const HT = 300;
  const y = (n: number) => HT - 20 - (n / max) * (HT - 40);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Le nombre de news notées par thème, des 7 jours d&apos;avant (à gauche) aux 7 derniers jours (à droite). La période et le thème choisis plus haut ne s&apos;appliquent pas ici.
        {partialCur
          ? " Attention : la collecte a commencé le 27/11. La semaine d'avant est hors collecte et les 7 derniers jours sont partiels : les pentes ne veulent encore rien dire."
          : partialPrev
            ? " Attention : la collecte a commencé le 27/11, la semaine d'avant est incomplète et la pente monte forcément pour l'instant."
            : ""}
      </p>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <svg viewBox={`0 0 ${W} ${HT}`} role="img" aria-label="Pentes par thème" className="w-full max-w-md">
          <line x1="80" y1="10" x2="80" y2={HT - 20} stroke="var(--color-line-strong)" />
          <line x1={W - 80} y1="10" x2={W - 80} y2={HT - 20} stroke="var(--color-line-strong)" />
          <text x="80" y={HT - 4} fontSize="11" textAnchor="middle" fill="var(--color-subtle)">
            semaine d&apos;avant
          </text>
          <text x={W - 80} y={HT - 4} fontSize="11" textAnchor="middle" fill="var(--color-subtle)">
            7 derniers jours
          </text>
          {data.map(({ c, prev, cur }) => (
            <g key={c.slug}>
              <line x1="80" y1={y(prev!)} x2={W - 80} y2={y(cur!)} stroke={colorOf(c.slug)} strokeWidth="2" />
              <circle cx="80" cy={y(prev!)} r="3" fill={colorOf(c.slug)} />
              <circle cx={W - 80} cy={y(cur!)} r="3" fill={colorOf(c.slug)} />
              <text x="72" y={y(prev!) + 4} fontSize="11" textAnchor="end" fill="var(--color-subtle)">
                {prev}
              </text>
              <text x={W - 72} y={y(cur!) + 4} fontSize="11" fill="var(--color-subtle)">
                {cur}
              </text>
            </g>
          ))}
        </svg>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
          {[...data]
            .sort((a, b) => b.cur! - b.prev! - (a.cur! - a.prev!))
            .map(({ c, prev, cur }) => (
              <li key={c.slug} className="flex items-baseline gap-2">
                <Dot slug={c.slug} />
                <span className="text-body">{c.name}</span>
                <span className="text-xs tabular-nums text-subtle">
                  {prev} puis {cur} ({cur! - prev! >= 0 ? "+" : ""}
                  {cur! - prev!})
                </span>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

// G4 38. Le mois en une page : les 10 affaires du mois, leur taille et leur durée
type MonthRow = { shown?: string | null; id: number; dossier_id: number | null; first_at: string; source_count: number; category: string | null; title_fr: string | null };
export async function MoisPageView({ supabase, base }: ViewProps) {
  const nowDubai = new Date(Date.now() + 4 * H);
  const monthStart = Date.UTC(nowDubai.getUTCFullYear(), nowDubai.getUTCMonth(), 1) - 4 * H;
  const monthName = new Date(monthStart + 5 * H).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: TZ });
  const { data, error } = await fetchPaged<MonthRow>(
    (from, to) =>
      supabase
        .from("clusters")
        .select("id, dossier_id, first_at, source_count, category, title_fr")
        .gte("first_at", new Date(monthStart).toISOString())
        .gt("source_count", 0)
        .eq("x_only", false)
        .not("scored_at", "is", null)
        .not("dossier_id", "is", null)
        .order("id")
        .range(from, to),
    20000,
  );
  if (error) return <Failed />;
  const g = new Map<number, MonthRow[]>();
  for (const r of data) g.set(r.dossier_id!, [...(g.get(r.dossier_id!) ?? []), r]);
  const top = [...g]
    .map(([id, list]) => ({ id, list, size: list.reduce((s, r) => s + r.source_count, 0), first: Math.min(...list.map((r) => Date.parse(r.first_at))), last: Math.max(...list.map((r) => Date.parse(r.first_at))) }))
    .sort((a, b) => b.size - a.size || b.list.length - a.list.length)
    .slice(0, 10);
  if (!top.length) return <Empty>Aucun dossier ce mois-ci pour l&apos;instant.</Empty>;
  const names = new Map<number, string>();
  const { data: ds, error: e2 } = await supabase.from("dossiers").select("id, title_fr").in("id", top.map((x) => x.id));
  if (e2) return <Failed />;
  for (const x of ds ?? []) names.set(x.id, x.title_fr);
  // Titre de repli (dossier sans nom) dans la langue de lecture, lu pour les seules news principales
  await fillShown(supabase, top.map((x) => [...x.list].sort((a, b) => b.source_count - a.source_count)[0]));
  const partial = COLLECT_START > monthStart;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1 border-b border-line-strong pb-3">
        <p className="m-0 text-xs uppercase tracking-[0.2em] text-subtle">Sommaire</p>
        <h2 className="m-0 font-serif text-3xl font-bold first-letter:uppercase">{monthName}</h2>
        <p className="m-0 text-sm text-muted">
          Les 10 affaires du mois les plus reprises (sources cumulées de leurs épisodes parus ce mois-ci), avec l&apos;écart entre leur premier et leur dernier épisode. La période choisie plus haut ne s&apos;applique pas ici.
          {partial ? " La collecte a commencé le 27/11 : ce mois est incomplet." : ""}
        </p>
      </header>
      <ol className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
        {top.map((x, i) => {
          const main = [...x.list].sort((a, b) => b.source_count - a.source_count)[0];
          return (
            <li key={x.id} className={`flex flex-col gap-1 border-t border-line pt-3 ${i === 0 ? "sm:col-span-2" : ""}`}>
              <span className="font-serif text-sm tabular-nums text-subtle">{String(i + 1).padStart(2, "0")}</span>
              <Link href={viewHref(base, "loupe", { dossier: x.id })} className={`font-serif font-bold text-fg [overflow-wrap:anywhere] hover:text-accent ${i === 0 ? "text-2xl" : "text-lg"}`}>
                {names.get(x.id) ?? main.shown ?? main.title_fr ?? "Sans titre"}
              </Link>
              <span className="flex flex-wrap items-center gap-x-3 text-xs text-subtle">
                <span className="inline-flex items-center gap-1.5">
                  <Dot slug={main.category} />
                  {plural(x.list.length, "épisode")}
                </span>
                <span>{plural(x.size, "source")}</span>
                {x.list.length > 1 && <span>{x.last - x.first < H ? "en moins d'une heure" : `épisodes étalés sur ${dur(x.last - x.first)}`}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// G4 44. Avant, pendant, après : le volume du thème d'une news majeure, trois jours avant et après
export async function AvantApresView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  const events = rows.filter((r) => r.m === "majeure" || r.m === "notable").sort(byImportance).slice(0, 15);
  if (!events.length) return <Empty>Aucune news majeure ou notable {scope} pour servir d&apos;événement.</Empty>;
  const asked = params.news ? Number(params.news) : null;
  const ev = events.find((r) => r.id === asked) ?? events[0];
  if (!ev.category) return <Empty>Cette news n&apos;a pas de thème.</Empty>;
  const day0 = dayOf(t(ev));
  const days = [-3, -2, -1, 0, 1, 2, 3].map((k) => {
    const start = Date.parse(`${day0}T00:00:00+04:00`) + k * D;
    return { k, start, label: dayLabel(dayOf(start + H)) };
  });
  const counts = await Promise.all(
    days.map(async (d) => {
      if (d.start > Date.now()) return { ...d, n: null as number | null, future: true };
      if (d.start + D <= COLLECT_START) return { ...d, n: null as number | null, future: false };
      const { count, error } = await supabase
        .from("clusters")
        .select("id", { count: "exact", head: true })
        .eq("category", ev.category!)
        .gte("first_at", new Date(d.start).toISOString())
        .lt("first_at", new Date(d.start + D).toISOString())
        .gt("source_count", 0)
        .eq("x_only", false)
        .not("scored_at", "is", null);
      return { ...d, n: error ? null : count ?? 0, future: false, error: !!error };
    }),
  );
  if (counts.some((c) => "error" in c && c.error)) return <Failed />;
  const max = Math.max(1, ...counts.map((c) => c.n ?? 0));
  const catName = cats.find((c) => c.slug === ev.category)?.name ?? ev.category;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Le nombre de news du thème « {catName} » chaque jour, trois jours avant la news choisie, le jour même et trois jours après (jours en heure locale). Les jours avant le 27/11 sont vides : la collecte
        n&apos;avait pas commencé.
      </p>
      <NewsPicker list={events} cur={ev} href={(id) => viewHref(base, "avant-apres", { news: id })} label="Choisir un autre événement (news majeures et notables)" />
      <h2 className="m-0 flex flex-wrap items-center gap-2 font-serif text-xl font-bold [overflow-wrap:anywhere]">
        <MagnitudeBadge m={ev.m} />
        <Link href={loupe(base, ev.id)} className="hover:text-accent">
          {title(ev)}
        </Link>
      </h2>
      <ol className="m-0 grid list-none grid-cols-7 items-end gap-1.5 p-0" aria-label="News par jour">
        {counts.map((c) => (
          <li key={c.k} className="flex flex-col items-center gap-1">
            <span className="text-xs tabular-nums text-subtle">{c.future ? "à venir" : c.start + D <= COLLECT_START ? "–" : c.start + D > Date.now() ? `${c.n} (en cours)` : c.n}</span>
            <span
              aria-hidden="true"
              className={`w-full rounded-t ${c.k === 0 ? "bg-accent" : "bg-line-strong"}`}
              style={{ height: `${c.n ? Math.max(4, (c.n / max) * 140) : 2}px`, background: c.k === 0 ? undefined : colorOf(ev.category!), opacity: c.k === 0 ? 1 : 0.5 }}
            />
            <span className={`text-center text-xs ${c.k === 0 ? "font-semibold text-fg" : "text-subtle"}`}>{c.k === 0 ? "le jour" : c.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// G4 30. Ce jour-là : tout ce qui est arrivé après la date choisie est masqué
export async function CeJourLaView({ supabase, rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const d = await sourceData(supabase, rows);
  if (d.error) return <Failed />;
  const days = [...new Set(rows.map((r) => dayOf(t(r))))].sort();
  const asked = params.date && days.includes(params.date) ? params.date : days[Math.max(0, days.length - 2)];
  const cut = Date.parse(`${asked}T00:00:00+04:00`) + D;
  const known = [...d.rowsById.values()]
    .filter((r) => t(r) < cut)
    .map((r) => {
      const ps = d.byCluster.get(r.id) ?? [];
      // Connue ce soir-là : publiée ET déjà entrée dans Pulse avant minuit
      return { r, then: ps.filter((p) => p.published < cut && p.seen < cut).length, now: ps.length };
    })
    .sort((a, b) => b.then - a.then || byImportance(a.r, b.r))
    .slice(0, 20);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Choisis un jour : la vue montre les news {scope} telles qu&apos;on les connaissait à minuit ce soir-là (heure locale), avec le nombre de rédactions à ce moment, et à côté celui d&apos;aujourd&apos;hui.
        Une reprise compte si elle était publiée et déjà entrée dans Pulse avant minuit. Les titres et le thème sont ceux d&apos;aujourd&apos;hui.
      </p>
      <nav aria-label="Jour de coupure" className="flex flex-wrap gap-1.5">
        {days.map((day) => (
          <Link key={day} href={viewHref(base, "ce-jour-la", { date: day })} aria-current={day === asked ? "true" : undefined} className={chip(day === asked)}>
            {dayLabel(day)}
          </Link>
        ))}
      </nav>
      {!known.length ? (
        <Empty>Rien n&apos;était encore connu à cette date.</Empty>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {known.map(({ r, then, now }) => (
            <li key={r.id} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
              <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                <Dot slug={r.category} />
                {title(r)}
              </Link>
              <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">
                {plural(then, "rédaction")} ce soir-là{now > then ? `, ${now} aujourd'hui` : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
