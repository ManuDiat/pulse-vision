/**
 * Vues du lot 2 : le temps (galerie 3). Composants serveur, sans requête en plus :
 * tout se calcule à partir des news classées de la période (heure de publication, dossier, ampleur).
 * Les heures sont celles d'Emmanuel (Dubaï, UTC+4).
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { viewHref, type ViewRow } from "@/lib/viewdata";
import type { ViewProps } from "@/components/Views";

const TZ = "Asia/Dubai";
const H = 3600_000;
const frame = "overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]";
const rowLink = "flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);

/** Heure (0-23) et jour (AAAA-MM-JJ) à Dubaï */
export const hourOf = (iso: string) => Number(new Date(iso).toLocaleString("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }));
export const dayOf = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: TZ });
export const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });
export const at = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit" });
/** Durée lisible : « 5 h », « 2,5 j » */
export const dur = (ms: number) => {
  const h = ms / H;
  if (h < 1) return "moins d'1 h";
  if (h < 36) return `${Math.round(h)} h`;
  return `${(Math.round((h / 24) * 10) / 10).toLocaleString("fr-FR")} j`;
};
export const t = (r: ViewRow) => Date.parse(r.first_at);
/** Titre affiché d'une news, dans la langue de lecture choisie (les calculs sur les mots lisent title_fr) */
export const title = (r: ViewRow) => r.shown ?? r.title_fr ?? "Sans titre";

/** Dossiers de la période : épisodes dans l'ordre, nom, thème dominant */
export function dossiersOf(rows: ViewRow[], names: Map<number, string>) {
  const by = new Map<number, ViewRow[]>();
  for (const r of rows) {
    if (r.dossier_id == null) continue;
    const g = by.get(r.dossier_id);
    if (g) g.push(r);
    else by.set(r.dossier_id, [r]);
  }
  return [...by.entries()].map(([id, items]) => {
    items.sort((a, b) => t(a) - t(b));
    const cats = new Map<string, number>();
    for (const i of items) if (i.category) cats.set(i.category, (cats.get(i.category) ?? 0) + 1);
    const category = [...cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { id, name: names.get(id) ?? items.map((i) => i.shown ?? i.title_fr).find((t) => !!t?.trim()) ?? "Sans titre", items, category, first: t(items[0]), last: t(items[items.length - 1]) };
  });
}

// 1. Jours de silence : depuis quand on n'a plus parlé de chaque grande entreprise
/** Grandes entreprises et sujets suivis par défaut, reconnus dans le titre français */
/** Mot entier, y compris à côté de lettres accentuées (« métadonnées » ne compte pas pour Meta) */
export const word = (alts: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "iu");
export const ACTORS: [string, (title: string) => boolean][] = [
  ["OpenAI", (x) => word("OpenAI|ChatGPT|Codex|Sora|Altman").test(x) || /\bGPT-\d/i.test(x)],
  ["Anthropic", (x) => word("Anthropic|Claude|Amodei").test(x)],
  ["Google", (x) => word("Google|Gemini|DeepMind|Alphabet").test(x)],
  ["Meta", (x) => word("Meta|Llama|Zuckerberg").test(x)],
  ["Microsoft", (x) => word("Microsoft|Copilot|Azure").test(x)],
  ["Nvidia", (x) => word("Nvidia|Blackwell|Jensen Huang").test(x)],
  ["Apple", (x) => word("Apple|iPhone|Siri").test(x)],
  // Musk seul peut désigner Tesla ou SpaceX : il faut un indice xAI
  ["xAI", (x) => word("xAI|Grok").test(x)],
  ["Mistral", (x) => word("Mistral").test(x)],
  ["Amazon", (x) => word("Amazon|AWS|Alexa").test(x)],
  ["DeepSeek", (x) => word("DeepSeek").test(x)],
  ["Chine (labos)", (x) => word("Qwen|Alibaba|Moonshot|Kimi|Zhipu|GLM|Baidu|Tencent|ByteDance|MiniMax").test(x)],
];

export function SilenceView({ rows, scope, base }: ViewProps) {
  const now = Date.now();
  const list = ACTORS.map(([name, test]) => {
    const hits = rows.filter((r) => test(r.title_fr ?? "")).sort((a, b) => t(b) - t(a));
    return { name, hits, last: hits[0] };
  });
  const silence = (x: { last?: ViewRow }) => (x.last ? now - t(x.last) : Number.MAX_SAFE_INTEGER);
  const quiet = [...list].sort((a, b) => silence(b) - silence(a));
  const max = Math.max(...list.filter((a) => a.last).map((a) => now - t(a.last!)), 6 * H);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Du plus silencieux au plus bavard {scope}. La barre mesure le temps écoulé depuis la dernière news qui le cite ; sans mention dans la période, le silence est au moins aussi long que la période.</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {quiet.map((a) => (
          <li key={a.name} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 border-b border-line py-2.5 last:border-b-0 md:grid-cols-[140px_1fr_90px]">
            <span className="font-serif text-base font-semibold text-fg">{a.name}</span>
            <span className="flex min-w-0 flex-col gap-1">
              {a.last && (
                <span className="h-1.5 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-full rounded-full bg-accent/70" style={{ width: `${Math.max(3, ((now - t(a.last)) / max) * 100)}%` }} />
                </span>
              )}
              {a.last ? (
                <Link href={viewHref(base, "loupe", { news: a.last.id })} className="truncate text-xs text-muted hover:text-fg">
                  {title(a.last)}
                </Link>
              ) : (
                <span className="text-xs text-subtle">Aucune mention {scope} : silence plus long que la période</span>
              )}
            </span>
            <span className="text-right text-sm tabular-nums text-body">
              {a.last ? dur(now - t(a.last)) : "—"}
              <span className="block text-xs text-subtle">
                {a.hits.length} news
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-subtle">Repérage par le nom dans le titre (OpenAI : aussi ChatGPT, GPT, Codex ; Anthropic : aussi Claude…).</p>
    </div>
  );
}

// 2. Durées de vie : combien de temps chaque affaire s'étend
export function DureesView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers).filter((d) => d.items.length > 1).sort((a, b) => b.last - b.first - (a.last - a.first));
  if (!ds.length) return <Empty>Aucun dossier de plusieurs news {scope}.</Empty>;
  const max = Math.max(...ds.map((d) => d.last - d.first), H);
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm text-muted">Du plus long au plus court : le temps entre la première et la dernière news de chaque affaire, observé {scope} (une affaire plus ancienne peut avoir commencé avant). Les dossiers d&apos;une seule news ne sont pas comptés.</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {ds.slice(0, 25).map((d) => (
          <li key={d.id} className="border-b border-line last:border-b-0">
            <Link href={viewHref(base, "loupe", { dossier: d.id })} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2.5 text-body hover:text-fg md:grid-cols-[minmax(0,40%)_1fr_80px]">
              <span className="truncate">{d.name}</span>
              <span className="order-last col-span-2 h-2 rounded-full bg-line md:order-none md:col-span-1" aria-hidden="true">
                <span className="block h-full rounded-full" style={{ width: `${Math.max(3, ((d.last - d.first) / max) * 100)}%`, background: colorOf(d.category) }} />
              </span>
              <span className="text-right text-sm tabular-nums">
                {dur(d.last - d.first)} <span className="text-xs text-subtle">· {d.items.length} news</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 3. Intervalles dépliés : le rythme des épisodes d'une affaire
export function IntervallesView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .filter((d) => d.items.length > 1)
    .sort((a, b) => b.items.length - a.items.length)
    .slice(0, 8);
  if (!ds.length) return <Empty>Aucun dossier d&apos;au moins deux news {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Chaque segment est l&apos;attente entre deux news de la même affaire : des segments égaux, c&apos;est une affaire régulière ; un long trou puis des points serrés, c&apos;est un rebond.</p>
      {ds.map((d) => {
        const span = d.last - d.first || 1;
        const gaps = d.items.slice(1).map((r, i) => t(r) - t(d.items[i]));
        const longest = Math.max(...gaps);
        return (
          <section key={d.id} className="flex flex-col gap-2">
            <h2 className="m-0 flex items-baseline justify-between gap-3 text-base">
              <Link href={viewHref(base, "loupe", { dossier: d.id })} className="font-serif font-semibold text-fg hover:text-accent">
                {d.name}
              </Link>
              <span className="shrink-0 text-xs font-normal text-subtle">
                {d.items.length} news sur {dur(span)}
              </span>
            </h2>
            <div className="relative h-8" aria-hidden="true">
              <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
              {d.items.map((r) => (
                <span
                  key={r.id}
                  className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-bg"
                  style={{ left: `${((t(r) - d.first) / span) * 100}%`, borderColor: colorOf(d.category) }}
                />
              ))}
            </div>
            <p className="m-0 text-xs text-muted">
              {gaps.length === 1 ? `Une seule attente : ${dur(gaps[0])}.` : `Attentes : ${gaps.map((g) => dur(g)).join(" · ")}. La plus longue : ${dur(longest)}.`}
            </p>
          </section>
        );
      })}
    </div>
  );
}

// 4. Anneaux de retour : débuts d'affaires ou suites tardives ?
export function AnneauxView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers);
  // Un seul premier épisode observé par dossier (départagé par l'id à heure égale)
  const head = new Map(ds.map((d) => [d.id, [...d.items].sort((a, b) => t(a) - t(b) || a.id - b.id)[0]]));
  const rings = [
    { key: "debut", label: "Début d'affaire", note: "premier épisode observé de son dossier, ou news seule", list: [] as ViewRow[] },
    { key: "jour", label: "Suite rapide", note: "moins de 24 h après le début", list: [] as ViewRow[] },
    { key: "tard", label: "Suite tardive", note: "24 h ou plus après le début", list: [] as ViewRow[] },
  ];
  for (const r of rows) {
    const h0 = r.dossier_id != null ? head.get(r.dossier_id) : undefined;
    if (!h0 || h0.id === r.id) rings[0].list.push(r);
    else rings[t(r) - t(h0) < 24 * H ? 1 : 2].list.push(r);
  }
  const total = rows.length || 1;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 md:grid-cols-3">
        {rings.map((g) => (
          <div key={g.key} className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-subtle">{g.label}</span>
            <span className="font-serif text-4xl font-bold tabular-nums text-fg">{Math.round((g.list.length / total) * 100)} %</span>
            <span className="text-xs text-muted">
              {g.list.length} news, {g.note}
            </span>
          </div>
        ))}
      </div>
      {rings.slice(1).map((g) => (
        <section key={g.key} className="flex flex-col">
          <TierTitle note={scope}>{g.label}s</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.list
              .sort((a, b) => t(b) - t(a))
              .slice(0, 8)
              .map((r) => (
                <li key={r.id} className="border-b border-line last:border-b-0">
                  <Link href={viewHref(base, "loupe", { news: r.id })} className={rowLink}>
                    <span>{title(r)}</span>
                    <span className="shrink-0 text-xs text-subtle">{r.dossier_id != null ? dossiers.get(r.dossier_id) ?? "" : ""}</span>
                  </Link>
                </li>
              ))}
            {g.list.length === 0 && <li className="py-2 text-sm text-subtle">Aucune {scope}.</li>}
          </ul>
        </section>
      ))}
    </div>
  );
}

// 5. Horloge de 24 heures : à quelle heure tombent les grosses news
export function HorlogeView({ rows, cats, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const S = 420;
  const c = S / 2;
  const R = 170;
  const pt = (hour: number, rad: number) => {
    const a = (hour / 24) * 2 * Math.PI - Math.PI / 2;
    return [c + rad * Math.cos(a), c + rad * Math.sin(a)];
  };
  const byHour = Array.from({ length: 24 }, () => [] as ViewRow[]);
  for (const r of rows) byHour[hourOf(r.first_at)].push(r);
  // Pic calculé sur les majeures et les notables seulement
  const bigCount = byHour.map((l) => l.filter((r) => r.m !== "mineure").length);
  const peak = bigCount.indexOf(Math.max(...bigCount));
  const big = rows.filter((r) => r.m !== "mineure").sort((a, b) => b.weight - a.weight).slice(0, 8);
  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start">
      <div className={`${frame} mx-auto w-full max-w-md shrink-0`}>
        <svg viewBox={`0 0 ${S} ${S}`} className="block h-auto w-full font-sans" aria-hidden="true">
          <circle cx={c} cy={c} r={R} fill="none" stroke="#343c49" />
          {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
            const [x, y] = pt(h, R + 18);
            return (
              <text key={h} x={x} y={y + 5} textAnchor="middle" fontSize={14} fill="#8e97a8">
                {h} h
              </text>
            );
          })}
          {rows.map((r) => {
            const h = hourOf(r.first_at) + new Date(r.first_at).getUTCMinutes() / 60;
            const rad = R - 14 - (r.m === "majeure" ? 70 : r.m === "notable" ? 40 : (r.id % 5) * 4);
            const [x, y] = pt(h, rad);
            return <circle key={r.id} cx={x} cy={y} r={3 + Math.min(r.editors, 12) * 0.7} fill={colorOf(r.category)} fillOpacity={r.m === "mineure" ? 0.35 : 0.75} />;
          })}
          <text x={c} y={c - 4} textAnchor="middle" fontSize={15} fill="#f4f1ea" className="font-serif" fontWeight={600}>
            Pic à {peak} h
          </text>
          <text x={c} y={c + 16} textAnchor="middle" fontSize={12} fill="#b0b7c5">
            {bigCount[peak]} majeures ou notables · heure de Dubaï
          </text>
        </svg>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <p className="m-0 text-sm text-muted">Chaque point est une news {scope}, posée à son heure de publication. Vers le centre : les majeures, puis les notables ; au bord : les mineures. Taille : nombre de rédactions.</p>
        <section className="flex flex-col">
          <TierTitle note="heure de publication">Les grosses news</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {big.map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={viewHref(base, "loupe", { news: r.id })} className={rowLink}>
                  <span>{title(r)}</span>
                  <span className="shrink-0 text-xs tabular-nums text-subtle">{at(r.first_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-fg">Relevé heure par heure</summary>
          <ul className="m-0 mt-2 grid list-none grid-cols-2 gap-x-6 gap-y-1 p-0 text-xs tabular-nums text-body sm:grid-cols-3">
            {byHour.map((l, h) =>
              l.length ? (
                <li key={h}>
                  {h} h : {l.length} news{bigCount[h] ? `, dont ${bigCount[h]} majeure${bigCount[h] > 1 ? "s" : ""} ou notable${bigCount[h] > 1 ? "s" : ""}` : ""}
                </li>
              ) : null,
            )}
          </ul>
        </details>
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-subtle">
          {cats.map((k) => (
            <li key={k.slug} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-full" style={{ background: colorOf(k.slug) }} aria-hidden="true" />
              {k.name}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// 6. Pendant ta nuit : ce qui s'est passé entre 23 h et 7 h (heure de Dubaï)
export function NuitView({ rows, base }: ViewProps) {
  const now = Date.now();
  // Dernière nuit commencée : depuis le dernier 23 h de Dubaï, jusqu'à 7 h ou jusqu'à maintenant si elle est en cours
  const today = dayOf(now);
  const elevenToday = Date.parse(`${today}T23:00:00+04:00`);
  const start = now >= elevenToday ? elevenToday : elevenToday - 24 * H;
  const end = Math.min(start + 8 * H, now);
  const ongoing = end === now;
  const night = rows.filter((r) => t(r) >= start && t(r) < end);
  // Les 30 plus importantes, racontées dans l'ordre de la nuit (de 23 h à 7 h)
  const shown = [...night]
    .sort((a, b) => b.weight - a.weight || b.forMe - a.forMe)
    .slice(0, 30)
    .sort((a, b) => t(a) - t(b));
  const label = `${new Date(start).toLocaleString("fr-FR", { timeZone: TZ, weekday: "long", hour: "2-digit", minute: "2-digit" })} → ${new Date(end).toLocaleString("fr-FR", { timeZone: TZ, weekday: "long", hour: "2-digit", minute: "2-digit" })}`;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        {ongoing ? "Ta nuit en cours" : "Ta dernière nuit"}, {label} (heure de Dubaï) : {night.length} news{night.length > shown.length ? ` (les ${shown.length} plus importantes)` : ""}, dans l&apos;ordre des heures. Les majeures et notables sont marquées.
      </p>
      {night.length === 0 ? (
        <Empty>Rien de publié cette nuit-là.</Empty>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {shown.map((r) => (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <Link href={viewHref(base, "loupe", { news: r.id })} className="grid min-h-11 grid-cols-[52px_1fr] items-baseline gap-3 py-2.5 text-body hover:text-fg">
                <span className="text-xs tabular-nums text-subtle">{new Date(r.first_at).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}</span>
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  {r.m !== "mineure" && <MagnitudeBadge m={r.m} />}
                  <span>{title(r)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// 7. Demi-vie : ce qui est encore chaud, ce qui refroidit
/** Demi-vie selon l'ampleur : une majeure reste chaude plus longtemps */
const HALF_LIFE = { majeure: 36, notable: 18, mineure: 8 } as const;
export function DemiVieView({ rows, scope, base }: ViewProps) {
  const now = Date.now();
  const list = rows
    .map((r) => ({ r, heat: 2 ** (-(now - t(r)) / H / HALF_LIFE[r.m]) }))
    .filter((x) => x.r.m !== "mineure" || x.r.editors >= 2)
    .sort((a, b) => b.heat * (1 + b.r.weight) - a.heat * (1 + a.r.weight))
    .slice(0, 25);
  if (!list.length) return <Empty>Aucune news majeure, notable ou reprise par au moins deux rédactions {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm text-muted">
        Les mineures reprises par une seule rédaction sont laissées de côté. La jauge se vide de moitié toutes les {HALF_LIFE.majeure} h pour une majeure, {HALF_LIFE.notable} h pour une notable, {HALF_LIFE.mineure} h pour une mineure. Les plus chaudes et les plus lourdes en tête.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.map(({ r, heat }) => (
          <li key={r.id} className="border-b border-line last:border-b-0">
            <Link href={viewHref(base, "loupe", { news: r.id })} className="grid min-h-11 grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2.5 text-body hover:text-fg md:grid-cols-[1fr_120px_48px]">
              <span className="col-span-2 md:col-span-1">{title(r)}</span>
              <span className="h-1.5 rounded-full bg-line" aria-hidden="true">
                <span className={`block h-full rounded-full ${heat > 0.5 ? "bg-accent" : "bg-accent/40"}`} style={{ width: `${Math.max(2, heat * 100)}%` }} />
              </span>
              <span className="text-right text-xs tabular-nums text-subtle">{Math.round(heat * 100)} %</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 8. Quand l'actu tombe : jours × tranches de 4 heures
export function HeuresView({ rows, scope }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const slots = ["0-4 h", "4-8 h", "8-12 h", "12-16 h", "16-20 h", "20-24 h"];
  // Tous les jours de la période, même sans news
  const firstT = Math.min(...rows.map(t));
  const days: string[] = [];
  for (let d = dayOf(firstT); d <= dayOf(Date.now()); d = dayOf(Date.parse(`${d}T12:00:00Z`) + 24 * H)) days.push(d);
  const grid = new Map<string, ViewRow[]>();
  for (const r of rows) {
    const k = `${dayOf(t(r))}|${Math.floor(hourOf(r.first_at) / 4)}`;
    const g = grid.get(k);
    if (g) g.push(r);
    else grid.set(k, [r]);
  }
  const max = Math.max(...[...grid.values()].map((g) => g.length), 1);
  const slotTotals = slots.map((_, j) => days.reduce((s, d) => s + (grid.get(`${d}|${j}`)?.length ?? 0), 0));
  const best = slotTotals.indexOf(Math.max(...slotTotals));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Nombre de news publiées par tranche de 4 heures (heure de Dubaï) {scope}. Plus la case est vive, plus il en tombe ; « maj. » indique les majeures. La tranche la plus active : {slots[best]}.
      </p>
      <div className="overflow-x-auto" role="region" aria-label="Tableau des heures" tabIndex={0}>
        <table className="w-full min-w-[480px] border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <th scope="col" className="w-20" />
              {slots.map((s) => (
                <th key={s} scope="col" className="text-xs font-normal text-subtle">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d}>
                <th scope="row" className="sticky left-0 z-10 bg-bg pr-2 text-left text-xs font-normal capitalize text-subtle">
                  {dayLabel(d)}
                </th>
                {slots.map((_, j) => {
                  const g = grid.get(`${d}|${j}`) ?? [];
                  const maj = g.filter((r) => r.m === "majeure").length;
                  return (
                    <td key={j} className="h-12 rounded-md text-center tabular-nums" style={{ background: `rgb(240 188 112 / ${g.length ? 0.08 + (g.length / max) * 0.62 : 0.03})` }}>
                      <span className={g.length / max > 0.55 ? "font-semibold text-bg" : "text-body"}>{g.length || ""}</span>
                      {maj > 0 && <span className="block text-[10px] leading-3 text-rose-200">{maj} maj.</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
