/**
 * Vues du lot 4 : comparer et trier (galerie 3). Composants serveur, à partir des news classées de la période ;
 * seul l'entonnoir compte en plus les articles collectés. Les réglages passent par l'URL (listes fermées).
 */
import Link from "next/link";
import { FullTitle } from "@/components/AffairIcons";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { ACTORS, at, dayLabel, dayOf, dossiersOf, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const frame = "overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]";
const rowLink = "flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg";
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") ? "s" : ""}`;
const forMe = (r: ViewRow) => (r.relevance ?? 0) >= 58 || r.verdict === 1;
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
/** Thèmes présents, dans l'ordre des réglages ; les news sans thème connu vont dans « Non classé » */
function themesOf(rows: ViewRow[], cats: ViewProps["cats"]) {
  const known = new Set(cats.map((c) => c.slug));
  const list = cats.filter((c) => rows.some((r) => r.category === c.slug)).map((c) => ({ ...c, rows: rows.filter((r) => r.category === c.slug) }));
  const other = rows.filter((r) => !r.category || !known.has(r.category));
  if (other.length) list.push({ slug: "autre", name: "Non classé", rows: other });
  return list;
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
};
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString("fr-FR");
/** Tous les jours de Dubaï couverts par la période */
function periodDays(base: ViewBase) {
  const end = Date.now();
  const out: string[] = [];
  for (let ms = end - periodHours(base) * H; ms < end + 24 * H; ms += 24 * H) {
    const d = dayOf(Math.min(ms, end));
    if (!out.includes(d)) out.push(d);
  }
  return out;
}

// 1. Rang dans son thème : la place de chaque news dans son thème, selon les rédactions
export function RangView({ rows, cats, scope, base }: ViewProps) {
  const themes = themesOf(rows, cats);
  if (!themes.length) return <Empty>Aucune news {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Dans chaque thème {scope}, les 6 news les plus reprises (nombre de rédactions ; à égalité, même rang). « Hors norme » : au moins le double de la médiane du thème et 3 rédactions ou plus.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {themes.map((th) => {
          const sorted = [...th.rows].sort((a, b) => b.editors - a.editors || byPriority(a, b));
          const med = median(th.rows.map((r) => r.editors));
          return (
            <section key={th.slug} className="flex flex-col">
              <TierTitle note={`${plural(th.rows.length, "news")} · médiane ${fmt(med)} réd.`}>
                <span style={{ color: colorOf(th.slug) }}>{th.name}</span>
              </TierTitle>
              <ol className="m-0 flex list-none flex-col p-0">
                {sorted.slice(0, 6).map((r) => {
                  const i = sorted.findIndex((x) => x.editors === r.editors);
                  const odd = r.editors >= 3 && r.editors >= 2 * med;
                  return (
                    <li key={r.id} className="border-b border-line last:border-b-0">
                      <Link href={loupe(base, r.id)} className={rowLink}>
                        <span className="flex gap-2">
                          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-subtle">
                            {i + 1}/{sorted.length}
                          </span>
                          <span>
                            {title(r)}
                            {odd && <span className="ml-2 rounded-full border border-accent/50 px-1.5 text-[11px] text-accent">hors norme</span>}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-subtle">{r.editors} réd.</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// 2. Profils de dispersion : comment la reprise varie dans chaque thème
export function DispersionView({ rows, cats, scope }: ViewProps) {
  const themes = themesOf(rows, cats).map((th) => {
    const e = th.rows.map((r) => r.editors);
    return { ...th, med: median(e), q1: quantile(e, 0.25), q3: quantile(e, 0.75), max: Math.max(...e) };
  });
  if (!themes.length) return <Empty>Aucune news {scope}.</Empty>;
  const top = Math.max(...themes.map((th) => th.max), 1);
  const x = (v: number) => `${(v / top) * 100}%`;
  const widest = [...themes].sort((a, b) => b.q3 - b.q1 - (a.q3 - a.q1))[0];
  const tie = themes.length < 2 || themes.filter((th) => th.q3 - th.q1 === widest.q3 - widest.q1).length > 1;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-base text-body">
        {tie ? "Écart le plus large (à égalité ou seul thème)" : "Couverture la plus inégale"} {scope} : <strong className="text-fg">{widest.name}</strong> (la moitié centrale de ses news va de {fmt(widest.q1)} à {fmt(widest.q3)} rédactions).
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {themes.map((th) => (
          <li key={th.slug} className="grid gap-1 md:grid-cols-[200px_1fr_150px] md:items-center md:gap-4">
            <span className="text-sm font-semibold" style={{ color: colorOf(th.slug) }}>
              {th.name}
            </span>
            <span className="relative h-6 rounded-md bg-[#11141a]" aria-hidden="true">
              <span className="absolute top-1/2 h-px bg-line-strong" style={{ left: 0, width: x(th.max) }} />
              <span className="absolute top-1 bottom-1 rounded-sm" style={{ left: x(th.q1), width: `max(2px, calc(${x(th.q3)} - ${x(th.q1)}))`, background: colorOf(th.slug), opacity: 0.55 }} />
              <span className="absolute top-0 bottom-0 w-0.5 bg-fg" style={{ left: x(th.med) }} />
              <span className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg/70" style={{ left: x(th.max) }} />
            </span>
            <span className="text-xs tabular-nums text-muted">
              médiane {fmt(th.med)} · {fmt(th.q1)} à {fmt(th.q3)} · max {th.max} <span className="text-subtle">({th.rows.length} news)</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-subtle">Bande colorée : la moitié centrale des news du thème. Trait blanc : la médiane. Point : la news la plus reprise. Unité : rédactions.</p>
    </div>
  );
}

// 3. Poids du premier : la part des vues X qui revient à la news la plus vue de chaque thème
export function PoidsPremierView({ rows, cats, scope, base }: ViewProps) {
  const themes = themesOf(rows, cats)
    .map((th) => {
      const withX = th.rows.filter((r) => (r.x_views ?? 0) > 0);
      const total = withX.reduce((s, r) => s + (r.x_views ?? 0), 0);
      const first = [...withX].sort((a, b) => (b.x_views ?? 0) - (a.x_views ?? 0))[0];
      return { ...th, total, first, share: total ? (first?.x_views ?? 0) / total : 0, count: withX.length, all: th.rows.length };
    })
    .filter((th) => th.total > 0)
    .sort((a, b) => b.share - a.share);
  if (!themes.length) return <Empty>Aucune news vue sur X {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Par thème {scope}, la part des vues X captée par sa news la plus vue. Une barre presque pleine : une seule news concentre l&apos;attention.</p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {themes.map((th) => (
          <li key={th.slug} className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold" style={{ color: colorOf(th.slug) }}>
                {th.name}
              </span>
              <span className="tabular-nums text-body">
                {Math.round(th.share * 100)} % <span className="text-xs text-subtle">de {Math.round(th.total).toLocaleString("fr-FR")} vues, {th.count} news vues sur X sur {th.all}</span>
              </span>
            </span>
            <span className="h-2 rounded-full bg-line" aria-hidden="true">
              <span className="block h-full rounded-full" style={{ width: `${th.share * 100}%`, background: colorOf(th.slug) }} />
            </span>
            {th.first && (
              <Link href={loupe(base, th.first.id)} className="truncate text-xs text-muted hover:text-fg">
                {title(th.first)}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// 4. Dossiers à taille égale : la composition de chaque affaire, mineures / notables / majeures
export function CompositionView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .filter((d) => d.items.length >= 2)
    .map((d) => ({ ...d, n: { majeure: d.items.filter((i) => i.m === "majeure").length, notable: d.items.filter((i) => i.m === "notable").length, mineure: d.items.filter((i) => i.m === "mineure").length } }))
    .sort((a, b) => b.items.length - a.items.length || b.n.majeure - a.n.majeure)
    .slice(0, 20);
  if (!ds.length) return <Empty>Aucun dossier de plusieurs news {scope}.</Empty>;
  const parts = [
    ["majeure", "Majeures", "#f0bc70"],
    ["notable", "Notables", "#8e97a8"],
    ["mineure", "Mineures", "#343c49"],
  ] as const;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Les 20 affaires {scope} qui ont le plus de news, toutes à la même largeur : on compare leur composition, pas leur taille. Le nombre de news est indiqué à droite.</p>
      <ul className="m-0 flex list-none gap-x-4 p-0 text-xs text-body">
        {parts.map(([k, label, c]) => (
          <li key={k} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: c }} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
      <ul className="m-0 flex list-none flex-col p-0">
        {ds.map((d) => (
          <li key={d.id} className="border-b border-line last:border-b-0">
            <Link href={viewHref(base, "loupe", { dossier: d.id })} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2.5 text-body hover:text-fg md:grid-cols-[minmax(0,40%)_1fr_70px]">
              <span className="truncate">{d.name}</span>
              <span className="order-last col-span-2 flex h-3 overflow-hidden rounded-full md:order-none md:col-span-1" aria-hidden="true">
                {parts.map(([k, , c]) => (d.n[k] ? <span key={k} style={{ width: `${(d.n[k] / d.items.length) * 100}%`, background: c }} /> : null))}
              </span>
              <span className="text-right text-sm tabular-nums">
                {d.items.length} news
                <span className="sr-only">
                  {" "}
                  : {d.n.majeure} majeures, {d.n.notable} notables, {d.n.mineure} mineures
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 5. Podium par thème : les trois news les plus reprises, la plus pertinente signalée
export function PodiumView({ rows, cats, scope, base }: ViewProps) {
  const themes = themesOf(rows, cats);
  if (!themes.length) return <Empty>Aucune news {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Par thème {scope}, les trois news les plus reprises (rédactions, puis ampleur). L&apos;étiquette « pour toi » marque la plus pertinente des trois.</p>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {themes.map((th) => {
          const top3 = [...th.rows].sort((a, b) => b.editors - a.editors || RANK[b.m] - RANK[a.m] || byPriority(a, b)).slice(0, 3);
          const best = [...top3].filter((r) => r.relevance != null).sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0))[0];
          // Dans l'ordre des rangs pour la lecture ; la marche 1 est placée au centre à l'affichage
          const h = [96, 64, 44];
          const place = [2, 1, 3];
          return (
            <section key={th.slug} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
              <h2 className="m-0 text-sm font-semibold" style={{ color: colorOf(th.slug) }}>
                {th.name}
              </h2>
              <ol className="m-0 grid list-none grid-cols-3 items-end gap-1.5 p-0">
                {top3.map((r, i) => (
                  <li key={r.id} className="flex flex-col justify-end gap-1" style={{ order: place[i] }}>
                    <FullTitle text={title(r)}>
                      <Link href={loupe(base, r.id)} className="line-clamp-4 text-xs/4 text-body hover:text-fg">
                        <span className="sr-only">{["Premier", "Deuxième", "Troisième"][i]} : </span>
                        {title(r)}
                      </Link>
                    </FullTitle>
                    {r === best && <span className="w-fit rounded-full border border-accent/50 px-1.5 text-[10px] text-accent">pour toi</span>}
                    <span className="flex items-start justify-center rounded-t-md pt-1 text-sm font-semibold tabular-nums text-fg" style={{ height: h[i], background: `color-mix(in srgb, ${colorOf(th.slug)} ${i === 0 ? 60 : 35}%, #101216)` }} aria-hidden="true">
                      {i + 1}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// 6. Classement qui bouge : la place de chaque affaire jour après jour
export function ClassementView({ rows, dossiers, scope, base }: ViewProps) {
  const days = periodDays(base);
  if (days.length < 2) return <Empty>Ce classement compare plusieurs jours : choisis 3 jours ou 7 jours.</Empty>;
  const ds = dossiersOf(rows, dossiers);
  if (ds.length < 2) return <Empty>Pas assez d&apos;affaires {scope}.</Empty>;
  // Poids cumulé de chaque affaire à la fin de chaque jour ; classement des 8 plus lourdes à la fin
  // Poids sans fraîcheur (heft) pour ne pas favoriser le dernier jour ; rang parmi toutes les affaires, chaque jour
  const cum = ds.map((d) => ({ d, w: days.map((day) => d.items.filter((i) => dayOf(t(i)) <= day).reduce((s, i) => s + i.heft, 0)) }));
  const rank = days.map((_, k) => {
    const order = cum.filter((c) => c.w[k] > 0).sort((a, b) => b.w[k] - a.w[k]);
    return new Map(order.map((c, i) => [c.d.id, i + 1]));
  });
  const top = [...cum].filter((c) => c.w[days.length - 1] > 0).sort((a, b) => b.w[days.length - 1] - a.w[days.length - 1]).slice(0, 8);
  if (!top.length) return <Empty>Pas assez d&apos;affaires {scope}.</Empty>;
  const ROWS = 10;
  const W = 900;
  const Hh = 40 + ROWS * 40;
  const x = (k: number) => 40 + (k / (days.length - 1)) * (W - 300);
  const y = (r: number) => 20 + (r - 1) * 40;
  const leader = top[0];
  // Début de la série en tête qui court jusqu'au dernier jour
  let firstLead = days.length - 1;
  while (firstLead > 0 && rank[firstLead - 1].get(leader.d.id) === 1) firstLead--;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-base text-body">
        En tête à la fin : <Link href={viewHref(base, "loupe", { dossier: leader.d.id })} className="font-semibold text-fg hover:text-accent">{leader.d.name}</Link>
        {firstLead < days.length - 1 ? `, en tête sans interruption depuis ${dayLabel(days[firstLead])}` : ", passée en tête le dernier jour"}.
      </p>
      <div className={`${frame} overflow-x-auto`}>
        <svg viewBox={`0 0 ${W} ${Hh}`} className="block h-auto w-full min-w-[640px] font-sans" aria-hidden="true">
          {days.map((d, k) => (
            <text key={d} x={x(k)} y={Hh - 6} textAnchor="middle" fontSize={13} fill="#8e97a8">
              {dayLabel(d)}
            </text>
          ))}
          {top.map((c) => {
            const pts = days.map((_, k) => [k, rank[k].get(c.d.id)] as const).filter((p): p is readonly [number, number] => p[1] != null && p[1] <= ROWS);
            const col = colorOf(c.d.category);
            const last = pts[pts.length - 1];
            return (
              <g key={c.d.id}>
                <polyline points={pts.map(([k, r]) => `${x(k)},${y(r)}`).join(" ")} fill="none" stroke={col} strokeWidth={3} strokeOpacity={0.8} />
                {pts.map(([k, r]) => (
                  <circle key={k} cx={x(k)} cy={y(r)} r={6} fill={col} />
                ))}
                {last && (
                  <text x={x(last[0]) + 14} y={y(last[1]) + 5} fontSize={14} fill="#e6e2d8">
                    {c.d.name.length > 34 ? `${c.d.name.slice(0, 33)}…` : c.d.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <ol className="m-0 flex list-none flex-col p-0">
        {top.map((c, i) => (
          <li key={c.d.id} className="border-b border-line last:border-b-0">
            <Link href={viewHref(base, "loupe", { dossier: c.d.id })} className={rowLink}>
              <span>
                <span className="mr-2 text-xs tabular-nums text-subtle">{i + 1}</span>
                {c.d.name}
              </span>
              <span className="shrink-0 text-xs text-subtle">{days.map((_, k) => rank[k].get(c.d.id) ?? "–").join(" → ")}</span>
            </Link>
          </li>
        ))}
      </ol>
      <p className="m-0 text-xs text-subtle">Rang parmi toutes les affaires {scope}, par poids cumulé (ampleur et reprises, selon les poids actuels) à la fin de chaque jour. Le graphique montre les 8 premières à la fin et les 10 premiers rangs ; la liste donne tous leurs rangs.</p>
    </div>
  );
}

// 7. Petits multiples par labo : une mini-courbe par grande entreprise, même échelle
export function LabosView({ rows, scope, base }: ViewProps) {
  const days = periodDays(base);
  const labs = ACTORS.map(([name, test]) => {
    const hits = rows.filter((r) => test(r.title_fr ?? ""));
    return { name, hits, per: days.map((d) => hits.filter((r) => dayOf(t(r)) === d).length) };
  }).sort((a, b) => b.hits.length - a.hits.length);
  if (!labs.some((l) => l.hits.length)) return <Empty>Aucune grande entreprise citée {scope}.</Empty>;
  const max = Math.max(...labs.flatMap((l) => l.per), 1);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Une mini-courbe par entreprise {scope} : son nombre de news par jour (dates de Dubaï), toutes à la même échelle. Repérage par le nom dans le titre.</p>
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-4">
        {labs.map((l) => {
          const top = [...l.hits].sort(byImportance)[0];
          return (
            <li key={l.name} className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-3">
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-serif text-base font-semibold text-fg">{l.name}</span>
                <span className="text-xs tabular-nums text-subtle">{l.hits.length}</span>
              </span>
              <span className="flex h-12 items-end gap-0.5 border-b border-line" aria-hidden="true">
                {l.per.map((v, k) => (
                  <span key={k} className="flex-1 rounded-t-sm bg-accent/70" style={{ height: `${(v / max) * 100}%` }} />
                ))}
              </span>
              <span className="sr-only">{l.per.map((v, k) => `${dayLabel(days[k])} : ${v}`).join(", ")}</span>
              {top ? (
                <FullTitle text={title(top)}>
                  <Link href={loupe(base, top.id)} className="line-clamp-2 text-xs text-muted hover:text-fg">
                    {title(top)}
                  </Link>
                </FullTitle>
              ) : (
                <span className="text-xs text-subtle">Rien {scope}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 8. Palmarès sans doublon : le meilleur titre de chaque affaire
export function PalmaresView({ rows, dossiers, scope, base }: ViewProps) {
  const seen = new Set<number>();
  const list = [...rows].sort((a, b) => b.heft - a.heft || byPriority(a, b)).filter((r) => r.dossier_id == null || (!seen.has(r.dossier_id) && !!seen.add(r.dossier_id)));
  if (!list.length) return <Empty>Aucune news {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les news les plus lourdes {scope} (ampleur et reprises), en ne gardant que la meilleure de chaque dossier ; une news hors dossier compte seule. {plural(list.length, "sujet")} différents pour {plural(rows.length, "news")}{list.length > 30 ? ", 30 affichés" : ""}.
      </p>
      <ol className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 30).map((r, i) => (
          <li key={r.id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, r.id)} className={rowLink}>
              <span className="flex gap-2">
                <span className="w-6 shrink-0 text-right text-xs tabular-nums text-subtle">{i + 1}</span>
                <span>
                  {title(r)}
                  {r.dossier_id != null && <span className="block text-xs text-subtle">{dossiers.get(r.dossier_id) ?? "dossier"}</span>}
                </span>
              </span>
              <MagnitudeBadge m={r.m} />
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

// 9. Filtres avec aperçu : chaque filtre affiche ce qui resterait si on l'ajoutait
const FILTERS: { key: string; label: string; test: (r: ViewRow) => boolean }[] = [
  { key: "majeures", label: "Majeures", test: (r) => r.m === "majeure" },
  { key: "notables", label: "Majeures et notables", test: (r) => r.m !== "mineure" },
  { key: "pour-toi", label: "Pour toi", test: forMe },
  { key: "reprises", label: "3 rédactions ou plus", test: (r) => r.editors >= 3 },
  { key: "dossier", label: "Dans un dossier", test: (r) => r.dossier_id != null },
  { key: "x", label: "Vue sur X", test: (r) => (r.x_count ?? 0) > 0 },
  { key: "suivis", label: "Sujets suivis", test: (r) => r.followed },
];
export function FiltresView({ rows, scope, params, base }: ViewProps) {
  const on = new Set((params.f ?? "").split(",").filter((k) => FILTERS.some((f) => f.key === k)));
  const active = FILTERS.filter((f) => on.has(f.key));
  const kept = rows.filter((r) => active.every((f) => f.test(r)));
  const hrefWith = (keys: string[]) => viewHref(base, "filtres", { f: keys.length ? keys.join(",") : undefined });
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Les filtres se cumulent. Le chiffre à côté de chaque filtre : combien de news resteraient {scope} si tu l&apos;actives (ou si tu le retires).</p>
      <nav aria-label="Filtres" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const isOn = on.has(f.key);
          const next = isOn ? active.filter((a) => a !== f) : [...active, f];
          const count = rows.filter((r) => next.every((n) => n.test(r))).length;
          return (
            <Link key={f.key} href={hrefWith(next.map((n) => n.key))} aria-label={`${isOn ? "Retirer" : "Ajouter"} ${f.label} : ${count} news`} aria-current={isOn ? "true" : undefined} className={chip(isOn)}>
              {f.label}
              <span className={`tabular-nums ${count === 0 ? "text-rose-300" : "text-subtle"}`}>{count}</span>
            </Link>
          );
        })}
      </nav>
      <section className="flex flex-col">
        <TierTitle note={active.length ? active.map((a) => a.label).join(" + ") : "aucun filtre"}>{plural(kept.length, "news")}</TierTitle>
        {!kept.length ? (
          <p className="m-0 py-3 text-sm text-muted">{active.length ? "Plus rien avec ces filtres : retire-en un." : `Aucune news ${scope}.`}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {[...kept]
              .sort(byPriority)
              .slice(0, 30)
              .map((r) => (
                <li key={r.id} className="border-b border-line last:border-b-0">
                  <Link href={loupe(base, r.id)} className={rowLink}>
                    <span>{title(r)}</span>
                    <MagnitudeBadge m={r.m} />
                  </Link>
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// 10. Tri à étages : des critères dans l'ordre choisi ; on voit où le suivant départage
const CRITERIA = {
  a: { label: "Ampleur", value: (r: ViewRow) => RANK[r.m], show: (r: ViewRow) => r.m },
  p: { label: "Pertinence", value: (r: ViewRow) => (r.relevance == null ? -1 : Math.round(r.relevance / 10)), show: (r: ViewRow) => `pert. ${r.relevance ?? "—"}` },
  e: { label: "Reprises", value: (r: ViewRow) => r.editors, show: (r: ViewRow) => `${r.editors} réd.` },
  r: { label: "Récence", value: (r: ViewRow) => Math.floor(t(r) / H), show: (r: ViewRow) => at(r.first_at) },
} as const;
type Crit = keyof typeof CRITERIA;
export function EtagesView({ rows, scope, params, base }: ViewProps) {
  const asked = (params.ordre ?? "").split(",").filter((k): k is Crit => Object.hasOwn(CRITERIA, k));
  const order: Crit[] = [...new Set([...asked, "a", "p", "e", "r"] as Crit[])];
  const sorted = [...rows].sort((x, y) => {
    for (const k of order) {
      const d = CRITERIA[k].value(y) - CRITERIA[k].value(x);
      if (d) return d;
    }
    return y.id - x.id;
  });
  // Pour chaque news, le critère qui l'a séparée de la précédente
  const decidedBy = sorted.map((r, i) => (i === 0 ? null : order.find((k) => CRITERIA[k].value(sorted[i - 1]) !== CRITERIA[k].value(r)) ?? null));
  const up = (k: Crit) => {
    const i = order.indexOf(k);
    const next = [...order];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    return viewHref(base, "etages", { ordre: next.join(",") });
  };
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0" aria-label="Ordre des critères">
        {order.map((k, i) => (
          <li key={k} className="inline-flex items-center gap-1 rounded-full border border-line-strong px-3 py-1 text-sm text-body">
            <span className="text-xs text-subtle">{i + 1}.</span> {CRITERIA[k].label}
            {i > 0 && (
              <Link href={up(k)} className="ml-1 inline-flex size-7 items-center justify-center rounded-full text-accent hover:bg-accent-soft" aria-label={`Passer ${CRITERIA[k].label} avant ${CRITERIA[order[i - 1]].label}`}>
                <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                  <path d="M10 4 6 8l4 4" />
                </svg>
              </Link>
            )}
          </li>
        ))}
      </ol>
      <p className="m-0 text-sm text-muted">La flèche fait passer un critère avant le précédent. Pertinence arrondie à la dizaine (non notée en dernier), récence groupée par heure. En ambre, à droite : la valeur qui a départagé la news de celle du dessus (à égalité complète, la plus récemment créée passe devant).</p>
      <ol className="m-0 flex list-none flex-col p-0">
        {sorted.slice(0, 30).map((r, i) => (
          <li key={r.id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, r.id)} className={rowLink}>
              <span>
                {title(r)}
                {decidedBy[i] && <span className="sr-only"> (départagée par {CRITERIA[decidedBy[i]!].label})</span>}
              </span>
              <span className="max-w-[45%] text-right text-xs tabular-nums text-subtle">
                {order.map((k) => (
                  <span key={k} className={k === decidedBy[i] ? "text-accent" : ""}>
                    {k === "a" ? "" : " · "}
                    {k === "a" ? CRITERIA.a.show(r) : CRITERIA[k].show(r)}
                  </span>
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

// 11. Sélection par quotas : chaque thème reçoit des places, remplies par ses news les plus pertinentes
export function QuotasView({ rows, cats, scope, params, base }: ViewProps) {
  const themes = themesOf(rows, cats);
  if (!themes.length) return <Empty>Aucune news {scope}.</Empty>;
  const boosted = themes.find((th) => th.slug === params.tiroir);
  const places = (slug: string) => (slug === boosted?.slug ? 4 : 2);
  const total = themes.reduce((s, th) => s + Math.min(places(th.slug), th.rows.length), 0);
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Thème favorisé" className="flex flex-wrap gap-1.5">
        <Link href={viewHref(base, "quotas")} aria-current={!boosted ? "true" : undefined} className={chip(!boosted)}>
          2 places chacun
        </Link>
        {themes.map((th) => (
          <Link key={th.slug} href={viewHref(base, "quotas", { tiroir: th.slug })} aria-current={boosted === th ? "true" : undefined} className={chip(boosted === th)}>
            4 places pour {th.name}
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        Une sélection de {total} news {scope} : chaque thème a 2 places{boosted ? `, ${boosted.name} en a 4` : ""}, remplies par ses news les plus pertinentes pour toi.
      </p>
      <div className="grid gap-5 md:grid-cols-2">
        {themes.map((th) => (
          <section key={th.slug} className="flex flex-col">
            <TierTitle note={`${places(th.slug)} places · ${th.rows.length} news`}>
              <span style={{ color: colorOf(th.slug) }}>{th.name}</span>
            </TierTitle>
            <ul className="m-0 flex list-none flex-col p-0">
              {[...th.rows]
                .sort((a, b) => (b.relevance ?? -1) - (a.relevance ?? -1) || byPriority(a, b))
                .slice(0, places(th.slug))
                .map((r) => (
                  <li key={r.id} className="border-b border-line last:border-b-0">
                    <Link href={loupe(base, r.id)} className={rowLink}>
                      <span>{title(r)}</span>
                      <span className="shrink-0 text-xs tabular-nums text-subtle">{r.relevance ?? "—"}</span>
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

// 12. Titres au seuil : les derniers admis et les premiers exclus autour d'un seuil de pertinence
const SEUILS = ["40", "50", "58", "65", "70", "80"] as const;
export function SeuilView({ rows, scope, params, base }: ViewProps) {
  const seuil = Number(SEUILS.includes(params.min as (typeof SEUILS)[number]) ? params.min : "58");
  const scored = rows.filter((r) => r.relevance != null).sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0));
  if (!scored.length) return <Empty>Aucune news notée {scope}.</Empty>;
  const inside = scored.filter((r) => (r.relevance ?? 0) >= seuil);
  const outside = scored.filter((r) => (r.relevance ?? 0) < seuil);
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Seuil de pertinence" className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm text-muted">Seuil</span>
        {SEUILS.map((s) => (
          <Link key={s} href={viewHref(base, "seuil", { min: s === "58" ? undefined : s })} aria-current={Number(s) === seuil ? "true" : undefined} className={chip(Number(s) === seuil)}>
            {s}
          </Link>
        ))}
      </nav>
      <p className="m-0 text-base text-body">
        À {seuil}, tu gardes {plural(inside.length, "news")} sur {scored.length} notées {scope}
        {rows.length > scored.length ? ` (${rows.length - scored.length} sans note)` : ""}. Sur le site, « Pour toi » prend les notes de 58 et plus, plus tes « Plus comme ça ».
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        <section className="flex flex-col">
          <TierTitle note={`au seuil de ${seuil} ou juste au-dessus`}>Derniers admis</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {inside.slice(-6).reverse().map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, r.id)} className={rowLink}>
                  <span>{title(r)}</span>
                  <span className="shrink-0 text-xs tabular-nums text-accent">{r.relevance}</span>
                </Link>
              </li>
            ))}
            {!inside.length && <li className="py-2 text-sm text-muted">Aucune news à ce seuil.</li>}
          </ul>
        </section>
        <section className="flex flex-col">
          <TierTitle note={`juste en dessous de ${seuil}`}>Premiers exclus</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {outside.slice(0, 6).map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, r.id)} className={rowLink}>
                  <span>{title(r)}</span>
                  <span className="shrink-0 text-xs tabular-nums text-subtle">{r.relevance}</span>
                </Link>
              </li>
            ))}
            {!outside.length && <li className="py-2 text-sm text-muted">Rien n&apos;est exclu à ce seuil.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

// 13. Terminal : tout voir en lignes serrées, triables
const SORTS = {
  heure: { label: "Heure", by: (a: ViewRow, b: ViewRow) => t(b) - t(a) },
  red: { label: "Rédactions", by: (a: ViewRow, b: ViewRow) => b.editors - a.editors || t(b) - t(a) },
  x: { label: "Vues X", by: (a: ViewRow, b: ViewRow) => (b.x_views ?? -1) - (a.x_views ?? -1) || t(b) - t(a) },
  pert: { label: "Pertinence", by: (a: ViewRow, b: ViewRow) => (b.relevance ?? -1) - (a.relevance ?? -1) || t(b) - t(a) },
} as const;
const compact = (n: number | null) => (n == null ? "—" : n === 0 ? "0" : n >= 1e6 ? `${fmt(n / 1e6)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));
export function TerminalView({ rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const key = (params.tri && Object.hasOwn(SORTS, params.tri) ? params.tri : "heure") as keyof typeof SORTS;
  const list = [...rows].sort(SORTS[key].by).slice(0, 200);
  const head = (k: keyof typeof SORTS, cls: string) => (
    <th scope="col" className={`px-2 py-1.5 font-normal ${cls}`} aria-sort={k === key ? "descending" : undefined}>
      <Link href={viewHref(base, "terminal", { tri: k === "heure" ? undefined : k })} className={k === key ? "text-accent" : "text-subtle hover:text-fg"}>
        {SORTS[k].label}
      </Link>
    </th>
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm text-muted">
        {rows.length > 200 ? `Les 200 premières sur ${rows.length}` : plural(rows.length, "news")} {scope}. Toucher un en-tête trie la colonne. « Vues X » additionne les posts X rattachés à la news (« — » : aucun post rattaché) ; les posts X seuls sont dans l&apos;onglet Tweets du Fil.
      </p>
      <div className="relative w-full overflow-x-auto rounded-xl border border-line bg-[#0c0e12] focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label="Tableau des news">
        <table className="w-full min-w-[720px] font-mono text-xs">
          <thead className="border-b border-line text-left">
            <tr>
              {head("heure", "w-28")}
              {head("red", "w-16 text-right")}
              {head("x", "w-16 text-right")}
              {head("pert", "w-16 text-right")}
              <th scope="col" className="px-2 py-1.5 font-normal text-subtle">
                Titre
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="border-b border-line/60 last:border-b-0 hover:bg-white/5">
                <td className="px-2 py-1 whitespace-nowrap text-subtle tabular-nums">{at(r.first_at)}</td>
                <td className="px-2 py-1 text-right tabular-nums text-body">{r.editors}</td>
                <td className="px-2 py-1 text-right tabular-nums text-body" title={r.x_count ? `${r.x_count} post${r.x_count > 1 ? "s" : ""} X rattaché${r.x_count > 1 ? "s" : ""}` : "Aucun post X rattaché à cette news"}>{r.x_count ? compact(r.x_views) : "—"}</td>
                <td className={`px-2 py-1 text-right tabular-nums ${(r.relevance ?? 0) >= 58 ? "text-accent" : "text-body"}`}>{r.relevance ?? "—"}</td>
                <td className="px-2 py-1">
                  <Link href={loupe(base, r.id)} className={`hover:text-accent ${r.m === "majeure" ? "font-semibold text-fg" : "text-body"}`}>
                    <span className="mr-1.5 inline-block size-1.5 rounded-full align-middle" style={{ background: colorOf(r.category) }} aria-hidden="true" />
                    {title(r)}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// 14. Index de A à Z : chaque nom propre des titres, avec ses news et ses jours
const STOP = new Set(
  "Le La Les Un Une Des Du De Au Aux Et Ou Mais Pour Par Avec Sans Sur Sous Dans Selon Après Avant Comment Pourquoi Quand Qui Que Quoi Ce Cette Ces Son Sa Ses Leur Leurs Il Elle Ils Elles On Nous Vous Je Tu Plus Moins Pas Non Oui Face Entre Contre Vers Chez Lors Déjà Encore Aussi Même Tout Tous Toute Toutes Nouveau Nouvelle Nouveaux Nouvelles IA AI".split(" "),
);
export function IndexView({ rows, scope, base }: ViewProps) {
  const names = new Map<string, ViewRow[]>();
  for (const r of rows) {
    const words = new Set((r.title_fr ?? "").match(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}-]{1,}(?![\p{L}\p{N}])/gu) ?? []);
    for (const w of words) {
      if (STOP.has(w)) continue;
      const l = names.get(w);
      if (l) l.push(r);
      else names.set(w, [r]);
    }
  }
  const entries = [...names.entries()].filter(([, l]) => l.length >= 2).sort((a, b) => a[0].localeCompare(b[0], "fr", { sensitivity: "base" }));
  if (!entries.length) return <Empty>Pas assez de noms qui reviennent {scope}.</Empty>;
  const letters = [...new Set(entries.map(([w]) => w[0].toLocaleUpperCase("fr").normalize("NFD")[0]))];
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Les mots à majuscule qui reviennent dans au moins deux titres {scope} (repérage automatique : un nom composé peut être coupé), comme l&apos;index d&apos;un livre. Toucher un nom ouvre sa news la plus importante.</p>
      <nav aria-label="Lettres" className="flex flex-wrap gap-1">
        {letters.map((L) => (
          <a key={L} href={`#idx-${L}`} className="inline-flex size-9 items-center justify-center rounded-md border border-line text-sm text-body hover:border-accent/50 hover:text-fg">
            {L}
          </a>
        ))}
      </nav>
      <div className="columns-1 gap-8 md:columns-2">
        {letters.map((L) => (
          <section key={L} id={`idx-${L}`} className="mb-4 break-inside-avoid scroll-mt-24">
            <h2 className="m-0 mb-1 font-serif text-xl font-bold text-accent">{L}</h2>
            <ul className="m-0 flex list-none flex-col p-0">
              {entries
                .filter(([w]) => w[0].toLocaleUpperCase("fr").normalize("NFD")[0] === L)
                .map(([w, l]) => {
                  const top = [...l].sort(byImportance)[0];
                  const days = [...new Set(l.map((r) => dayOf(t(r))))].sort();
                  return (
                    <li key={w} className="border-b border-line/60 py-1.5 last:border-b-0">
                      <Link href={loupe(base, top.id)} className="flex items-baseline justify-between gap-3 text-sm text-body hover:text-fg">
                        <span className="font-semibold text-fg">{w}</span>
                        <span className="text-xs tabular-nums text-subtle">
                          {l.length} news · {days.map(dayLabel).join(", ")}
                        </span>
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

// 15. Entonnoir : de tout ce qui a été collecté à ce qui compte
export async function EntonnoirView({ supabase, rows, scope, base }: ViewProps) {
  const since = new Date(Date.now() - periodHours(base) * H).toISOString();
  const news = () => {
    const q = supabase.from("clusters").select("id", { count: "exact", head: true }).gte("first_at", since).gt("source_count", 0).eq("x_only", false);
    return base.theme ? q.eq("category", base.theme) : q;
  };
  const [art, clu, scored] = await Promise.all([supabase.from("articles").select("id", { count: "exact", head: true }).gte("first_seen_at", since), news(), news().not("scored_at", "is", null)]);
  const failed = art.error || clu.error || scored.error;
  if (failed) return <Empty>Les compteurs n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const collected = art.count ?? 0;
  const steps = [
    { label: "News (articles regroupés)", n: clu.count ?? 0, note: "un même fait repris par plusieurs sources compte une fois" },
    { label: "Notées par l'IA", n: scored.count ?? 0, note: "résumé, pertinence, ampleur" },
    { label: "Gardées", n: rows.length, note: "sans les promos, vides et « Moins comme ça »" },
    { label: "Notables ou majeures", n: rows.filter((r) => r.m !== "mineure").length, note: "à connaître" },
    { label: "Majeures", n: rows.filter((r) => r.m === "majeure").length, note: "qui changent quelque chose" },
  ];
  const max = Math.max(...steps.map((x) => x.n), 1);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Ce qui reste à chaque étape, parmi les news apparues {scope}. En amont, {collected.toLocaleString("fr-FR")} articles collectés sur la même durée, tous thèmes et posts X compris (un même fait repris par plusieurs sources ne fait qu&apos;une news).
      </p>
      <ol className="m-0 flex list-none flex-col items-center gap-1.5 p-0">
        {steps.map((s, i) => (
          <li key={s.label} className="flex w-full flex-col items-center gap-0.5">
            <span className="text-sm text-fg">
              <span className="font-semibold tabular-nums">{s.n.toLocaleString("fr-FR")}</span> {s.label.toLowerCase()}
            </span>
            <span className="h-3 rounded-full" style={{ width: `${(s.n / max) * 100}%`, minWidth: s.n ? 4 : 0, background: `color-mix(in srgb, #f0bc70 ${30 + i * 12}%, #101216)` }} aria-hidden="true" />
            <span className="text-xs text-subtle">
              {s.note}
              {i > 0 && steps[i - 1].n > 0 ? ` · ${Math.round((s.n / steps[i - 1].n) * 100)} % de l'étape d'avant` : ""}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
