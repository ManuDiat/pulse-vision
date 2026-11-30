/**
 * Vues du lot 3 : la fin de la galerie 1 (semaine rejouable, sujet suivi, archipel, métro, calendrier,
 * rivière, mosaïque, sismographes, diptyque, radar, échos). Composants serveur ; seule « Échos croisés »
 * lit en plus d'où viennent les reprises. Heures de Dubaï.
 */
import Link from "next/link";
import { BubbleLegend, BubbleMap, colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { ACTORS, at, dayLabel, dayOf, dossiersOf, dur, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK, toBubbles } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { VIEW_PERIODS, acteursOf, topicLinks, viewHref, type ViewBase, type ViewRow, suivisOf } from "@/lib/viewdata";
import { WIDE_ACTORS, nameKey } from "@/lib/actors";
import { AffairIcons, FullTitle } from "@/components/AffairIcons";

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

/** Durée de la période regardée, en heures */
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
/** Tranches de temps pour les courbes : 5 min sur 1 h, 20 min sur 4 h, 30 min sur 6 h, 1 h sur 12 h, 2 h sur 24 h, 6 h sur 3 jours, 12 h sur 7 jours */
function bins(base: ViewBase) {
  const hours = periodHours(base);
  const step = (hours <= 1 ? 1 / 12 : hours <= 4 ? 1 / 3 : hours <= 6 ? 0.5 : hours <= 12 ? 1 : hours <= 24 ? 2 : hours <= 72 ? 6 : 12) * H;
  // Fenêtre exacte de la période (celle de la requête) : la dernière tranche finit maintenant
  const end = Date.now();
  const n = Math.round((hours * H) / step);
  return { step, start: end - n * step, n };
}
/** Tous les jours de Dubaï couverts par la période, même sans news */
function periodDays(base: ViewBase) {
  const end = Date.now();
  const out: string[] = [];
  for (let ms = end - periodHours(base) * H; ; ms += 24 * H) {
    const d = dayOf(Math.min(ms, end));
    if (!out.includes(d)) out.push(d);
    if (ms >= end) break;
  }
  if (!out.includes(dayOf(end))) out.push(dayOf(end));
  return out;
}
const stepLabel = (step: number) => (step < H ? `${Math.round(step / 60_000)} minutes` : `${step / H} heure${step > H ? "s" : ""}`);
const binLabel = (ms: number, step: number) =>
  step < 24 * H ? new Date(ms).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", weekday: step >= 6 * H ? "short" : undefined, hour: "2-digit", minute: "2-digit" }) : dayLabel(dayOf(ms));

/** Thèmes présents, dans l'ordre des réglages */
const catsIn = (rows: ViewRow[], cats: ViewProps["cats"]) => cats.filter((c) => rows.some((r) => r.category === c.slug));

// 1. Semaine rejouable : quand chaque affaire a démarré, et laquelle a enflé le plus vite
export function SemaineView({ rows, dossiers, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const days = periodDays(base);
  // ?jour= : on rejoue jusqu'à la fin de ce jour (index dans la liste des jours)
  const idx = params.jour != null && Number(params.jour) < days.length ? Number(params.jour) : days.length - 1;
  const until = days[idx];
  const shown = rows.filter((r) => dayOf(t(r)) <= until);
  const all = dossiersOf(shown, dossiers)
    .map((d) => ({ ...d, weight: d.items.reduce((s, i) => s + i.weight, 0), fast: d.items.filter((i) => t(i) - d.first < 24 * H).length }))
    .sort((a, b) => b.weight - a.weight);
  const ds = all.slice(0, 14);
  const start = Date.parse(`${days[0]}T00:00:00+04:00`);
  const end = Date.parse(`${days[days.length - 1]}T00:00:00+04:00`) + 24 * H;
  const x = (ms: number) => `${((ms - start) / (end - start)) * 100}%`;
  const fastest = [...all].sort((a, b) => b.fast - a.fast || b.weight - a.weight)[0];
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Rejouer jusqu'au" className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm text-muted">Rejouer jusqu&apos;au</span>
        {days.map((d, i) => (
          <Link key={d} href={viewHref(base, "loupe-semaine", { jour: i === days.length - 1 ? undefined : i })} aria-current={i === idx ? "true" : undefined} className={chip(i === idx)}>
            {dayLabel(d)}
          </Link>
        ))}
      </nav>
      {fastest && fastest.fast > 1 && (
        <p className="m-0 text-base text-body">
          Le plus d&apos;épisodes en 24 heures : <Link href={viewHref(base, "loupe", { dossier: fastest.id })} className="font-semibold text-fg hover:text-accent">{fastest.name}</Link>, {plural(fastest.fast, "news")} dans les 24 heures qui suivent son premier épisode observé {scope}.
        </p>
      )}
      {!ds.length ? (
        <Empty>Aucun dossier jusqu&apos;à ce jour.</Empty>
      ) : (
        <div className={`${frame} p-4`}>
          <div className="relative mb-2 ml-0 h-5 text-xs text-subtle md:ml-[34%]" aria-hidden="true">
            {days.map((d, i) => (
              <span key={d} className={`absolute -translate-x-1/2 ${days.length > 4 && i % 2 ? "hidden md:inline" : ""}`} style={{ left: x(Date.parse(`${d}T12:00:00+04:00`)) }}>
                {dayLabel(d)}
              </span>
            ))}
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {ds.map((d) => (
              <li key={d.id} className="grid gap-1 md:grid-cols-[34%_1fr] md:items-center">
                <FullTitle text={d.name}>
                <Link href={viewHref(base, "loupe", { dossier: d.id })} className="block truncate pr-3 text-sm text-body hover:text-fg">
                  {d.name}
                  <span className="sr-only">
                    {" "}
                    : {plural(d.items.length, "news")}, du {at(d.items[0].first_at)} au {at(d.items[d.items.length - 1].first_at)}
                    {d.items.some((i) => i.m === "majeure") ? `, dont ${plural(d.items.filter((i) => i.m === "majeure").length, "majeure")}` : ""}
                  </span>
                </Link>
                </FullTitle>
                <span className="relative h-5" aria-hidden="true">
                  <span className="absolute top-1/2 h-px bg-line-strong" style={{ left: x(d.first), width: `calc(${x(d.last)} - ${x(d.first)})` }} />
                  {d.items.map((i) => (
                    <span
                      key={i.id}
                      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                      style={{ left: x(t(i)), width: 6 + RANK[i.m] * 4, height: 6 + RANK[i.m] * 4, background: colorOf(d.category), opacity: i.m === "mineure" ? 0.55 : 0.95 }}
                    />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="m-0 text-xs text-subtle">Les 14 affaires les plus lourdes {scope}. Chaque point est un épisode ; plus il est gros, plus il compte.</p>
    </div>
  );
}

// 2. Carte d'un sujet suivi : tes sujets (Réglages) ou une grande entreprise
export async function SujetView({ supabase, rows, dossiers, cats, scope, params, base }: ViewProps) {
  const { data: topics, error: topicsError } = await supabase.from("topics").select("id, slug, name").is("archived_at", null).order("name");
  if (topicsError) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const mine = ((topics ?? []) as { id: number; slug: string; name: string }[]).map((tp) => ({ key: `s${tp.id}`, slug: tp.slug as string | null, name: tp.name, topic: tp.id }));
  // Acteurs repérés (sans ceux masqués, ni ceux qui portent déjà le nom d'un de tes sujets)
  const mineNames = new Set(mine.map((m) => nameKey(m.name)));
  const actors = ACTORS.filter(([name]) => !mineNames.has(nameKey(name))).map(([name]) => ({ key: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), slug: null as string | null, name, topic: null as number | null }));
  const choices = [...mine, ...actors];
  // Avec le filtre « Sujet suivi », la carte s'ouvre sur ce sujet
  const pick = (base.suivi ? choices.find((c) => c.slug === suivisOf(base)[0]) : undefined) ?? choices.find((c) => c.key === params.sujet) ?? choices[0];
  if (!pick)
    return (
      <Empty>
        Aucun sujet à montrer : tu ne suis encore aucun sujet et tous les acteurs repérés sont masqués.{" "}
        <Link href="/reglages?onglet=sujets" className="text-accent underline underline-offset-4">
          Gérer mes sujets
        </Link>
      </Empty>
    );
  let list: ViewRow[];
  if (pick.topic != null) {
    const { links, error } = await topicLinks(supabase, rows.map((r) => r.id), [pick.topic]);
    if (error) return <Empty>Les news de ce sujet n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
    const ids = new Set(links.map((l) => l.cluster_id));
    list = rows.filter((r) => ids.has(r.id));
  } else {
    const test = ACTORS.find(([n]) => n === pick.name)![1];
    list = rows.filter((r) => test(r.title_fr ?? ""));
  }
  const bubbles = toBubbles(list, dossiers, null, 14, (id) => loupe(base, id));
  const top = [...list].sort(byImportance).slice(0, 12);
  return (
    <div className="flex flex-col gap-5">
      {[
        { label: "Tes sujets", list: mine },
        { label: "Acteurs repérés automatiquement", list: actors },
      ]
        .filter((g) => g.list.length)
        .map((g) => (
          <nav key={g.label} aria-label={g.label} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-subtle">{g.label}</span>
            {g.list.map((c) => (
              <Link key={c.key} href={viewHref({ ...base, suivi: undefined, acteur: undefined }, "sujet", { sujet: c === choices[0] ? undefined : c.key })} aria-current={c === pick ? "true" : undefined} className={chip(c === pick)}>
                {c.name}
              </Link>
            ))}
          </nav>
        ))}
      <p className="m-0 -mt-2 text-xs text-subtle">
        Les acteurs ne sont pas créés par l&apos;IA : le site les reconnaît à des mots repères dans les titres.{" "}
        <Link href="/reglages?onglet=sujets#acteurs" className="underline decoration-line-strong underline-offset-4 hover:text-fg">
          Les voir, les suivre ou les masquer
        </Link>
      </p>
      {!mine.length && (
        <p className="m-0 text-sm text-muted">
          Tu ne suis encore aucun sujet : en attendant, voici les grandes entreprises. <Link href="/reglages" className="text-accent underline decoration-accent/40 underline-offset-4">Suivre un sujet dans Réglages</Link>
        </p>
      )}
      {!list.length ? (
        <Empty>
          Rien sur {pick.name} {scope}.
        </Empty>
      ) : (
        <>
          <p className="m-0 text-base text-body">
            {plural(list.length, "news")} sur {pick.name} {scope}, dont {plural(list.filter((r) => r.m === "majeure").length, "majeure")} et {plural(new Set(list.map((r) => r.dossier_id).filter((d) => d != null)).size, "affaire")} suivie{new Set(list.map((r) => r.dossier_id).filter((d) => d != null)).size > 1 ? "s" : ""}.
          </p>
          <div className={frame}>
            <div className="hidden sm:block">
              <BubbleMap bubbles={bubbles} width={900} height={480} label={`Affaires autour de ${pick.name} ${scope}`} />
            </div>
            <div className="sm:hidden">
              <BubbleMap bubbles={bubbles.slice(0, 7)} width={400} height={520} label={`Affaires autour de ${pick.name} ${scope}`} />
            </div>
          </div>
          <BubbleLegend categories={catsIn(list, cats)} />
          <section className="flex flex-col">
            <TierTitle note="les plus importantes">{pick.name}</TierTitle>
            <ul className="m-0 flex list-none flex-col p-0">
              {top.map((r) => (
                <li key={r.id} className="border-b border-line last:border-b-0">
                  <Link href={loupe(base, r.id)} className={rowLink}>
                    <span>{title(r)}</span>
                    <MagnitudeBadge m={r.m} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {pick.topic == null && <p className="m-0 text-xs text-subtle">Repérage par le nom dans le titre (OpenAI : aussi ChatGPT, GPT, Codex ; Anthropic : aussi Claude…).</p>}
    </div>
  );
}

// 3. Archipel : les affaires reliées par les mêmes acteurs
export function ArchipelView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers);
  const isles = ACTORS.map(([name, test]) => ({ name, list: ds.filter((d) => d.items.some((i) => test(i.title_fr ?? ""))) })).filter((i) => i.list.length >= 2);
  const count = new Map<number, string[]>();
  for (const isle of isles) for (const d of isle.list) count.set(d.id, [...(count.get(d.id) ?? []), isle.name]);
  const bridges = ds.filter((d) => (count.get(d.id)?.length ?? 0) >= 2);
  if (!isles.length) return <Empty>Pas assez d&apos;affaires reliées {scope}. Essaie sur 7 jours.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Chaque île regroupe les affaires {scope} dont au moins une news cite le même acteur dans son titre (une île compte au moins deux affaires). Les ponts sont les affaires où plusieurs acteurs apparaissent, dans le même titre ou dans des épisodes différents.</p>
      {bridges.length > 0 && (
        <section className="flex flex-col">
          <TierTitle note="affaires qui relient plusieurs acteurs">Ponts</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {bridges.slice(0, 10).map((d) => (
              <li key={d.id} className="border-b border-line last:border-b-0">
                <Link href={viewHref(base, "loupe", { dossier: d.id })} className={rowLink}>
                  <span>{d.name}</span>
                  <span className="max-w-[40%] text-right text-xs text-accent">{count.get(d.id)!.join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
        {isles
          .sort((a, b) => b.list.length - a.list.length)
          .map((isle) => (
            <li key={isle.name} className="flex flex-col gap-2 rounded-[28px] border border-line bg-card px-5 py-4">
              <h2 className="m-0 font-serif text-lg font-semibold text-fg">
                {isle.name} <span className="font-sans text-sm font-normal text-subtle">{plural(isle.list.length, "affaire")}</span>
              </h2>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {isle.list.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={viewHref(base, "loupe", { dossier: d.id })}
                      className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm hover:text-fg ${(count.get(d.id)?.length ?? 0) >= 2 ? "border-accent/60 text-fg" : "border-line-strong text-body"}`}
                      style={{ boxShadow: `inset 3px 0 0 ${colorOf(d.category)}` }}
                    >
                      {d.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
      </ul>
    </div>
  );
}

// 4. Métro des affaires : chaque affaire est une ligne, chaque épisode une station
export function MetroView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .filter((d) => d.items.length >= 2)
    .sort((a, b) => b.items.length - a.items.length || b.last - a.last)
    .slice(0, 8);
  if (!ds.length) return <Empty>Aucune affaire de plusieurs épisodes {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les 8 affaires {scope} qui ont le plus d&apos;épisodes. Les grosses stations sont les majeures ; le terminus est le dernier épisode.</p>
      <div className="grid gap-6 md:grid-cols-2">
        {ds.map((d) => (
          <section key={d.id} className="flex flex-col gap-2">
            <h2 className="m-0 flex items-center gap-2 text-sm font-semibold" style={{ color: colorOf(d.category) }}>
              <span className="inline-block h-1 w-6 rounded-full" style={{ background: colorOf(d.category) }} aria-hidden="true" />
              <Link href={viewHref(base, "loupe", { dossier: d.id })} className="hover:underline">
                {d.name}
              </Link>
            </h2>
            <ol className="m-0 flex list-none flex-col p-0">
              {d.items.map((i, k) => (
                <li key={i.id} className="relative grid grid-cols-[28px_1fr] gap-2">
                  <span className="relative flex justify-center" aria-hidden="true">
                    {k < d.items.length - 1 && <span className="absolute top-3 bottom-0 w-1 rounded-full" style={{ background: colorOf(d.category), opacity: 0.6 }} />}
                    {k > 0 && <span className="absolute top-0 h-3 w-1 rounded-full" style={{ background: colorOf(d.category), opacity: 0.6 }} />}
                    <span
                      className="relative mt-1.5 rounded-full border-2 bg-bg"
                      style={{ width: i.m === "majeure" ? 16 : 12, height: i.m === "majeure" ? 16 : 12, borderColor: colorOf(d.category), background: k === d.items.length - 1 ? colorOf(d.category) : undefined }}
                    />
                  </span>
                  <Link href={loupe(base, i.id)} className="flex flex-col pb-3 text-sm text-body hover:text-fg">
                    <span className="text-xs tabular-nums text-subtle">
                      {at(i.first_at)}
                      {k > 0 ? ` · ${dur(t(i) - t(d.items[k - 1]))} après` : " · départ"}
                    </span>
                    <span>
                      {title(i)}
                      {i.m === "majeure" && <span className="sr-only"> (majeure)</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

// 5. Calendrier thermique : jours × thèmes, la couleur dit le poids des news
export function CalendrierView({ rows, cats, scope, base }: ViewProps) {
  const days = periodDays(base);
  const themes = catsIn(rows, cats);
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const cell = (day: string, cat: string) => rows.filter((r) => r.category === cat && dayOf(t(r)) === day);
  const weightOf = (l: ViewRow[]) => l.reduce((s, r) => s + r.weight, 0);
  const max = Math.max(...days.flatMap((d) => themes.map((c) => weightOf(cell(d, c.slug)))), 1);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <p className="m-0 text-sm text-muted">Une case par jour et par thème {scope} (dates de Dubaï). Plus la case est vive, plus les news du jour pèsent (ampleur et reprises). Le chiffre : nombre de news. L&apos;intensité est relative à la case la plus chargée de ce tableau.</p>
      <div className="relative w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-1 text-sm" style={{ minWidth: 130 + days.length * 48 }}>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Thème</span>
              </th>
              {days.map((d) => (
                <th key={d} scope="col" className="px-1 text-center text-xs font-normal text-subtle">
                  {dayLabel(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {themes.map((c) => (
              <tr key={c.slug}>
                <th scope="row" className="pr-2 text-left text-xs font-normal whitespace-nowrap text-body">
                  {c.name}
                </th>
                {days.map((d) => {
                  const l = cell(d, c.slug);
                  const v = weightOf(l) / max;
                  const top = [...l].sort(byImportance)[0];
                  return (
                    <td key={d} className="h-11 rounded-md p-0 text-center tabular-nums" style={{ background: l.length ? `color-mix(in srgb, ${colorOf(c.slug)} ${Math.round(12 + v * 78)}%, #101216)` : "#161a21" }}>
                      {top ? (
                        <Link href={loupe(base, top.id)} className="flex h-11 items-center justify-center text-fg" title={title(top)}>
                          {l.length}
                          <span className="sr-only"> news ; la plus importante : {title(top)}</span>
                        </Link>
                      ) : (
                        <span className="text-subtle">
                          <span aria-hidden="true">·</span>
                          <span className="sr-only">aucune news</span>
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
      <section className="flex flex-col">
        <TierTitle note="la plus importante de chaque jour">Jour par jour</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {[...days].reverse().map((d) => {
            const top = rows.filter((r) => dayOf(t(r)) === d).sort(byImportance)[0];
            if (!top)
              return (
                <li key={d} className="border-b border-line py-2 text-sm text-subtle last:border-b-0">
                  {dayLabel(d)} : aucune news
                </li>
              );
            return (
              <li key={d} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, top.id)} className={rowLink}>
                  <span>
                    <span className="mr-2 text-xs text-subtle">{dayLabel(d)}</span>
                    {title(top)}
                  </span>
                  <MagnitudeBadge m={top.m} />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** Poids de chaque thème par tranche de temps */
function series(rows: ViewRow[], themes: { slug: string }[], base: ViewBase) {
  const { step, start, n } = bins(base);
  const data = themes.map((c) => {
    const v = Array.from({ length: n }, () => 0);
    for (const r of rows) {
      if (r.category !== c.slug) continue;
      const k = Math.min(n - 1, Math.floor((t(r) - start) / step));
      if (k >= 0 && k < n) v[k] += r.weight;
    }
    return { slug: c.slug, v };
  });
  return { step, start, n, data };
}

// 6. Rivière des thèmes : la part de chaque thème au fil du temps
export function RiviereView({ rows, cats, scope, base }: ViewProps) {
  const themes = catsIn(rows, cats);
  if (!themes.length) return <Empty>Aucune news {scope}.</Empty>;
  const { step, start, n, data } = series(rows, themes, base);
  const W = 900;
  const Hh = 340;
  const totals = Array.from({ length: n }, (_, k) => data.reduce((s, d) => s + d.v[k], 0));
  const max = Math.max(...totals, 1);
  const xs = (k: number) => (n === 1 ? W / 2 : (k / (n - 1)) * W);
  // Courbes empilées autour du milieu (flux) : chaque thème est une bande
  const lower = Array.from({ length: n }, (_, k) => Hh / 2 - (totals[k] / max) * (Hh / 2 - 10));
  const bands = data.map((d) => {
    const top = lower.map((y) => y);
    const bottom = lower.map((y, k) => y + (d.v[k] / max) * (Hh - 20));
    for (let k = 0; k < n; k++) lower[k] = bottom[k];
    const path = `M${top.map((y, k) => `${xs(k)},${y}`).join("L")}L${bottom
      .map((y, k) => [xs(k), y] as const)
      .reverse()
      .map(([x, y]) => `${x},${y}`)
      .join("L")}Z`;
    const third = Math.max(1, Math.floor(n / 3));
    return { slug: d.slug, path, sum: d.v.reduce((a, b) => a + b, 0), last: d.v.slice(-third).reduce((a, b) => a + b, 0), first: d.v.slice(0, third).reduce((a, b) => a + b, 0) };
  });
  const lead = [...bands].sort((a, b) => b.sum - a.sum)[0];
  // Monte : la plus forte hausse entre le premier et le dernier tiers de la période (même durée)
  const rising = [...bands].sort((a, b) => b.last - b.first - (a.last - a.first))[0];
  const tie = bands.filter((b) => b.sum === lead.sum).length > 1;
  const name = (slug: string) => cats.find((c) => c.slug === slug)?.name ?? slug;
  const ticks = [0, Math.floor(n / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-base text-body">
        {tie ? "Plusieurs thèmes à égalité" : "En tête en poids cumulé"} {scope} : <strong className="text-fg">{name(lead.slug)}</strong>.
        {rising.slug !== lead.slug && rising.last > rising.first && (
          <>
            {" "}
            Plus forte hausse entre le début et la fin de la période : <strong className="text-fg">{name(rising.slug)}</strong>.
          </>
        )}
      </p>
      <div className={frame}>
        <svg viewBox={`0 0 ${W} ${Hh}`} className="block h-auto w-full font-sans" aria-hidden="true">
          {bands.map((b) => (
            <path key={b.slug} d={b.path} fill={colorOf(b.slug)} fillOpacity={0.8} stroke="#0c0e12" strokeWidth={1} />
          ))}
        </svg>
        <div className="flex justify-between px-3 pb-2 text-xs text-subtle" aria-hidden="true">
          {ticks.map((k) => (
            <span key={k}>{binLabel(start + k * step, step)}</span>
          ))}
        </div>
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-body">
        {[...bands]
          .sort((a, b) => b.sum - a.sum)
          .map((b) => (
            <li key={b.slug} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-full" style={{ background: colorOf(b.slug) }} aria-hidden="true" />
              {name(b.slug)} <span className="text-subtle">{Math.round((b.sum / (bands.reduce((s, x) => s + x.sum, 0) || 1)) * 100)} %</span>
            </li>
          ))}
      </ul>
      <p className="m-0 text-xs text-subtle">Épaisseur d&apos;une bande : poids des news du thème (ampleur et reprises), par tranche de {stepLabel(step)}.</p>
    </div>
  );
}

// 7. Mosaïque : la place de chaque thème (ou de chacun de tes sujets), et dedans celle de chaque affaire.
// Au survol, le titre entier de la case et la chronologie (demande d'Emmanuel du 30/11).
export async function MosaiqueView({ supabase, rows, dossiers, cats, scope, params, base }: ViewProps) {
  const bySubject = params.tri === "sujet";
  type Col = { key: string; name: string; color: string; zr: ViewRow[] };
  let cols: Col[];
  if (!bySubject) {
    cols = catsIn(rows, cats).map((c) => ({ key: c.slug, name: c.name, color: colorOf(c.slug), zr: rows.filter((r) => r.category === c.slug) }));
  } else {
    // Les sujets cochés dans Filtres, sinon tous tes sujets suivis ; les acteurs cochés s'ajoutent
    const wanted = suivisOf(base);
    const { data: tps, error: tpsError } = await supabase.from("topics").select("id, slug, name").is("archived_at", null).order("position").order("name");
    if (tpsError) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
    const topics = ((tps ?? []) as { id: number; slug: string; name: string }[]).filter((tp) => !wanted.length || wanted.includes(tp.slug));
    const member = new Map<number, Set<number>>();
    const { links, error } = await topicLinks(supabase, rows.map((r) => r.id), topics.map((tp) => tp.id));
    if (error) return <Empty>Les news de tes sujets n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
    for (const l of links) {
      const set = member.get(l.topic_id) ?? new Set<number>();
      set.add(l.cluster_id);
      member.set(l.topic_id, set);
    }
    const actors = acteursOf(base).map((slug) => WIDE_ACTORS.find((a) => a.slug === slug)).filter((a) => !!a);
    cols = [
      ...topics.map((tp) => ({ key: `s${tp.id}`, name: tp.name, color: "var(--color-accent-fg)", zr: rows.filter((r) => member.get(tp.id)?.has(r.id)) })),
      ...actors.map((a) => ({ key: `a-${a.slug}`, name: a.name, color: "var(--color-body)", zr: rows.filter((r) => a.test(r.title_fr ?? "")) })),
    ];
  }
  const themes = cols
    .map((c) => {
      const groups = toBubbles(c.zr, dossiers, null, 7, (id) => loupe(base, id));
      const total = c.zr.reduce((s, r) => s + r.weight, 0);
      const shown = groups.reduce((s, g) => s + g.weight * Math.max(1, g.items.length ** 0.5), 0);
      return { ...c, groups, total, shown };
    })
    .filter((x) => x.zr.length)
    .sort((a, b) => b.total - a.total);
  const modes = (
    <div role="group" aria-label="Découper par" className="inline-flex rounded-xl border border-line-strong bg-card p-0.5">
      {([["theme", "Par thème"], ["sujet", "Par sujet"]] as const).map(([k, label]) => (
        <Link
          key={k}
          href={viewHref(base, "mosaique", { ...params, tri: k === "sujet" ? "sujet" : undefined })}
          aria-current={(k === "sujet") === bySubject ? "true" : undefined}
          className={`inline-flex min-h-9 items-center rounded-lg px-3 text-sm ${(k === "sujet") === bySubject ? "bg-accent-soft font-semibold text-accent-fg" : "text-muted hover:text-fg"}`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
  if (!themes.length)
    return (
      <div className="flex flex-col gap-4">
        {modes}
        <Empty>{bySubject ? `Aucune news de tes sujets ${scope}.` : `Aucune news ${scope}.`}</Empty>
      </div>
    );
  const sum = themes.reduce((s, x) => s + x.total, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {modes}
        <p className="m-0 text-sm text-muted">
          {bySubject
            ? `Une colonne par sujet ${scope} (choisis les sujets et le thème dans Filtres). Une news peut compter pour plusieurs sujets.`
            : `La surface de chaque thème suit le poids de ses news ${scope}.`}{" "}
          Survole une case pour lire le titre entier.
        </p>
      </div>
      <div className={`${frame} flex flex-col gap-2 p-1 md:h-[520px] md:flex-row md:gap-1`}>
        {themes.map(({ key, name, color, groups, total, shown }, ci) => (
          <section key={key} className="flex min-h-0 min-w-0 flex-col gap-1 md:[flex:var(--f)]" style={{ "--f": `${Math.max(total / sum, 0.07)} 1 0` } as React.CSSProperties} aria-label={`${name}, ${Math.round((total / sum) * 100)} %`}>
            <h2 className="m-0 truncate px-1 text-xs font-semibold" style={{ color }} title={name}>
              {name} <span className="font-normal text-subtle">{Math.round((total / sum) * 100)} %</span>
            </h2>
            <ul className="m-0 flex min-h-0 flex-1 list-none flex-wrap gap-1 p-0 md:flex-col md:flex-nowrap">
              {groups.map((g) => (
                <li
                  key={g.key}
                  className="group/tile relative min-h-14 min-w-0 grow basis-[var(--b)] md:min-h-0 md:[flex:var(--f)]"
                  style={{ "--b": `${Math.max(30, ((g.weight * Math.max(1, g.items.length ** 0.5)) / (shown || 1)) * 100)}%`, "--f": `${(g.weight * Math.max(1, g.items.length ** 0.5)) / (shown || 1)} 1 0` } as React.CSSProperties}
                >
                  <Link
                    href={g.href}
                    aria-label={g.name}
                    className="flex h-full overflow-hidden rounded-md p-2 text-xs/4 text-fg hover:brightness-125"
                    style={{ background: `color-mix(in srgb, ${colorOf(g.category)} ${g.magnitude === "majeure" ? 70 : g.magnitude === "notable" ? 45 : 25}%, #101216)` }}
                  >
                    <span className="line-clamp-4 break-words">{g.name}</span>
                  </Link>
                  <div
                    role="tooltip"
                    className={`pointer-events-none absolute top-1 z-30 hidden w-72 flex-col gap-1.5 rounded-xl border border-line-strong bg-card p-3 opacity-0 shadow-[0_16px_36px_rgba(0,0,0,.5)] transition-opacity duration-150 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 motion-reduce:transition-none md:flex ${
                      ci >= themes.length - 2 && themes.length > 2 ? "right-1" : "left-1"
                    }`}
                  >
                    <span className="font-serif text-[15px]/5 font-semibold text-fg">{g.name}</span>
                    <span className="flex items-center justify-between gap-2 text-xs text-subtle">
                      {g.items.length > 1 ? `${g.items.length} épisodes` : "1 news"}
                      {/* Seules les icônes captent le clic : le reste de la bulle laisse passer le clic vers la case */}
                      <span className="group-hover/tile:pointer-events-auto group-focus-within/tile:pointer-events-auto">
                        <AffairIcons loupe={g.href} title={g.name} side="bottom" />
                      </span>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

// 8. Sismographes : quand chaque thème a tremblé
export function SismographesView({ rows, cats, scope, base }: ViewProps) {
  const themes = catsIn(rows, cats);
  if (!themes.length) return <Empty>Aucune news {scope}.</Empty>;
  const { step, start, n, data } = series(rows, themes, base);
  const max = Math.max(...data.flatMap((d) => d.v), 1);
  const W = 600;
  const Hh = 56;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">Un tracé par thème {scope}, par tranche de {stepLabel(step)} : chaque pic est un moment où le thème a pesé lourd. La même échelle pour tous les thèmes.</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {data.map((d) => {
          const c = themes.find((x) => x.slug === d.slug)!;
          const top = Math.max(...d.v);
          const peak = top > 0 ? d.v.indexOf(top) : -1;
          const quake = rows
            .filter((r) => r.category === d.slug && Math.min(n - 1, Math.floor((t(r) - start) / step)) === peak)
            .sort((a, b) => b.weight - a.weight)[0];
          const pts = d.v.map((v, k) => `${(k / Math.max(1, n - 1)) * W},${Hh - (v / max) * (Hh - 4)}`).join(" ");
          return (
            <li key={d.slug} className="grid gap-1 md:grid-cols-[180px_1fr_minmax(0,34%)] md:items-center md:gap-4">
              <span className="text-sm font-semibold" style={{ color: colorOf(d.slug) }}>
                {c.name}
              </span>
              <svg viewBox={`0 0 ${W} ${Hh}`} preserveAspectRatio="none" className="block h-14 w-full rounded-md bg-[#11141a]" aria-hidden="true">
                <line x1={0} x2={W} y1={Hh - 0.5} y2={Hh - 0.5} stroke="#343c49" />
                <polyline points={pts} fill="none" stroke={colorOf(d.slug)} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              </svg>
              {quake ? (
                <Link href={loupe(base, quake.id)} className="truncate text-xs text-muted hover:text-fg">
                  Pic {binLabel(start + peak * step, step)} : {title(quake)}
                </Link>
              ) : (
                <span className="text-xs text-subtle">Calme</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 9. Diptyque : ce qui compte pour le monde, ce qui compte pour toi
export function DiptyqueView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const world = [...rows].sort((a, b) => b.heft - a.heft || b.editors - a.editors).slice(0, 10);
  const me = [...rows].sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0) || b.heft - a.heft).slice(0, 10);
  const both = new Set(world.filter((r) => me.some((m) => m.id === r.id)).map((r) => r.id));
  const col = (head: string, note: string, list: ViewRow[], extra: (r: ViewRow) => string) => (
    <section className="flex min-w-0 flex-col">
      <TierTitle note={note}>{head}</TierTitle>
      <ol className="m-0 flex list-none flex-col p-0">
        {list.map((r, i) => (
          <li key={r.id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, r.id)} className={`${rowLink} ${both.has(r.id) ? "text-fg" : ""}`}>
              <span className="flex gap-2">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-subtle">{i + 1}</span>
                <span>
                  {title(r)}
                  {both.has(r.id) && <span className="ml-2 rounded-full border border-accent/50 px-1.5 text-[11px] text-accent">des deux côtés</span>}
                </span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-subtle">{extra(r)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-base text-body">
        {rows.length <= 10
          ? `Seulement ${plural(rows.length, "news")} ${scope} : les deux listes contiennent les mêmes, seul l'ordre change.`
          : both.size === 0
            ? `Aucune news en commun entre les deux listes ${scope}.`
            : `${plural(both.size, "news")} en commun entre les deux listes de 10 ${scope}.`}
      </p>
      <div className="grid gap-8 md:grid-cols-2">
        {col("Pour le monde", "ampleur et reprises", world, (r) => `${r.editors} réd.`)}
        {col("Pour toi", "pertinence", me, (r) => (r.relevance == null ? "non notée" : `${r.relevance}`))}
      </div>
    </div>
  );
}

// 10. Radar personnel : chaque thème, sa part du volume et sa part de ce qui est pour toi
export function RadarView({ rows, cats, scope, base }: ViewProps) {
  const themes = cats;
  if (!rows.length || themes.length < 3) return <Empty>Aucune news {scope}.</Empty>;
  const forMe = (r: ViewRow) => (r.relevance ?? 0) >= 58 || r.verdict === 1;
  const mine = rows.filter(forMe);
  const stats = themes.map((c) => {
    const all = rows.filter((r) => r.category === c.slug);
    const m = all.filter(forMe);
    return { c, all, m, volume: all.length / rows.length, share: mine.length ? m.length / mine.length : 0, best: [...m].sort(byPriority)[0] };
  });
  const S = 420;
  const cx = S / 2;
  const R = 150;
  const max = Math.max(...stats.flatMap((s) => [s.volume, s.share]), 0.2);
  const pt = (k: number, v: number) => {
    const a = (k / themes.length) * 2 * Math.PI - Math.PI / 2;
    return [cx + (v / max) * R * Math.cos(a), cx + (v / max) * R * Math.sin(a)] as const;
  };
  const poly = (key: "volume" | "share") => stats.map((s, k) => pt(k, s[key]).join(",")).join(" ");
  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start">
      <div className={`${frame} mx-auto w-full max-w-md shrink-0`}>
        <svg viewBox={`0 0 ${S} ${S}`} className="block h-auto w-full font-sans" aria-hidden="true">
          {[0.33, 0.66, 1].map((f) => (
            <polygon key={f} points={themes.map((_, k) => pt(k, f * max).join(",")).join(" ")} fill="none" stroke="#2a313c" />
          ))}
          {themes.map((c, k) => {
            const [x, y] = pt(k, max * 1.18);
            return (
              <text key={c.slug} x={x} y={y + 4} textAnchor="middle" fontSize={12} fill={colorOf(c.slug)}>
                {c.name.split(/[ ,]/)[0]}
              </text>
            );
          })}
          <polygon points={poly("volume")} fill="#8e97a8" fillOpacity={0.15} stroke="#8e97a8" strokeDasharray="4 3" />
          <polygon points={poly("share")} fill="#f0bc70" fillOpacity={0.22} stroke="#f0bc70" strokeWidth={2} />
        </svg>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <p className="m-0 text-sm text-muted">
          En pointillé gris, la part de chaque thème dans toutes les news {scope}. En ambre, sa part dans celles qui sont pour toi (pertinence 58 et plus, ou « Plus comme ça »). Un thème où l&apos;ambre dépasse le gris est un thème où l&apos;actu te parle.
        </p>
        {!mine.length && <p className="m-0 text-sm text-body">Aucune news pour toi {scope} : seule la part de volume est tracée.</p>}
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-subtle">
              <th scope="col" className="py-1 text-left font-normal">
                Thème
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                News
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Pour toi
              </th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.c.slug} className="border-t border-line">
                <th scope="row" className="py-2 text-left font-normal">
                  {s.best ? (
                    <Link href={loupe(base, s.best.id)} className="hover:text-fg" style={{ color: colorOf(s.c.slug) }}>
                      {s.c.name}
                    </Link>
                  ) : (
                    <span style={{ color: colorOf(s.c.slug) }}>{s.c.name}</span>
                  )}
                </th>
                <td className="py-2 text-right tabular-nums text-body">{s.all.length}</td>
                <td className="py-2 text-right tabular-nums text-fg">{s.m.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="m-0 text-xs text-subtle">Le nom d&apos;un thème ouvre sa news la plus intéressante pour toi.</p>
      </div>
    </div>
  );
}

// 11. Échos croisés : les news reprises par des mondes différents
const WORLDS = [
  { key: "presse", label: "Presse" },
  { key: "x", label: "X" },
  { key: "discussion", label: "Discussions" },
  { key: "recherche", label: "Recherche et code" },
] as const;
type World = (typeof WORLDS)[number]["key"];
const worldOf = (kind: string | null): World | null =>
  kind === "rss" ? "presse" : kind === "x" ? "x" : kind === "hn" || kind === "reddit" ? "discussion" : kind === "arxiv" || kind === "hf_papers" || kind === "hf_models" || kind === "github" ? "recherche" : null;

export async function EchosView({ supabase, rows, scope, base }: ViewProps) {
  const pool = [...rows].sort((a, b) => b.heft - a.heft).slice(0, 300);
  const worlds = new Map<number, Set<World>>();
  for (const r of pool) {
    const s = new Set<World>();
    if (r.editors > 0) s.add("presse");
    if ((r.x_count ?? 0) > 0) s.add("x");
    worlds.set(r.id, s);
  }
  let failed = false;
  for (const part of chunks(pool.map((r) => r.id))) {
    const { data, error } = await supabase.from("articles").select("cluster_id, mentions(discussion_url, sources(kind))").in("cluster_id", part);
    if (error) failed = true;
    for (const a of (data ?? []) as unknown as { cluster_id: number; mentions: { discussion_url: string | null; sources: { kind: string } | null }[] }[]) {
      for (const m of a.mentions ?? []) {
        const w = worldOf(m.sources?.kind ?? null);
        if (w) worlds.get(a.cluster_id)?.add(w);
        if (m.discussion_url && !/(^|\.)(x|twitter)\.com\//i.test(m.discussion_url.replace(/^https?:\/\//, ""))) worlds.get(a.cluster_id)?.add("discussion");
      }
    }
  }
  const list = pool
    .map((r) => ({ r, w: worlds.get(r.id)! }))
    .filter((x) => x.w.size >= 2)
    .sort((a, b) => b.w.size - a.w.size || b.r.heft - a.r.heft)
    .slice(0, 30);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">Parmi les 300 news les plus lourdes {scope}, celles qu&apos;on retrouve dans au moins deux mondes : presse, X, discussions (Hacker News, Reddit), recherche et code (arXiv, Hugging Face, GitHub). Plus elles traversent de mondes, plus elles sont haut.</p>
      {failed && <p className="m-0 text-sm text-rose-200">Une partie des reprises n&apos;a pas pu être lue : certains mondes peuvent manquer, la liste n&apos;est pas complète.</p>}
      {!list.length ? (
        <Empty>Aucune news reprise dans deux mondes {scope}.</Empty>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.map(({ r, w }) => (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <Link href={loupe(base, r.id)} className="flex flex-col gap-1 py-2.5 text-body hover:text-fg md:flex-row md:items-baseline md:justify-between md:gap-3">
                <span>{title(r)}</span>
                <span className="sr-only">Présente dans : {WORLDS.filter((x) => w.has(x.key)).map((x) => x.label).join(", ")}</span>
                <span className="flex shrink-0 gap-1">
                  {WORLDS.map((x) => (
                    <span key={x.key} className={`rounded px-1.5 text-[11px] ${w.has(x.key) ? "bg-accent-soft text-accent-fg" : "text-subtle opacity-40"}`} aria-hidden="true">
                      {x.label === "Recherche et code" ? "Rech." : x.label === "Discussions" ? "Disc." : x.label}
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
