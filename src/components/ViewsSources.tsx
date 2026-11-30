/**
 * Vues du lot 9 : les sources (galerie 4). Composants serveur. Une « rédaction » est le média d'origine d'un
 * article de presse (flux RSS ; pour Google News, le vrai média et non l'agrégateur). Les heures viennent de
 * articles.published_at (publication) et mentions.first_seen_at (entrée dans Pulse), affichées à l'heure de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { dur, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const TZ = "Asia/Dubai";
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
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const gap = (ms: number) => (ms < 60_000 ? "moins d'1 min" : ms < H ? `${Math.round(ms / 60_000)} min` : dur(ms));
const minuteOfDay = (ms: number) => {
  const [h, m] = new Date(ms).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).split(":").map(Number);
  return (h % 24) * 60 + m;
};
/** Identifiant d'URL d'une rédaction : son nom sans accents, en minuscules (32 caractères au plus) */
export const slugOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "") || "source";

type Source = {
  id: number;
  name: string;
  kind: string;
  active: boolean;
  last_status: string | null;
  last_error: string | null;
  last_fetched_at: string | null;
  consecutive_errors: number | null;
  last_item_count: number | null;
  created_at: string | null;
};
/**
 * Une reprise : la première publication d'une rédaction sur une news. `dated` dit si l'heure de publication vient
 * du flux (sinon c'est l'heure d'entrée dans Pulse) ; les comparaisons de vitesse n'utilisent que les reprises datées.
 */
export type Pub = { cluster: number; editor: string; slug: string; published: number; seen: number; dated: boolean; minute: number };
type Editor = { slug: string; name: string; pubs: Pub[] };
export type SourceData = {
  pubs: Pub[];
  /** Reprises de chaque news, de la plus ancienne à la plus récente */
  byCluster: Map<number, Pub[]>;
  /** Rédactions, de la plus active à la moins active */
  editors: Editor[];
  sources: Source[];
  /** Nombre d'articles de la période par source (tous types : presse, X, discussions) */
  perSource: Map<number, number>;
  rowsById: Map<number, ViewRow>;
  /** News lues (les plus importantes d'abord, plafonnées) sur le total de la période */
  read: number;
  error: boolean;
};

const ROWS_MAX = 2500;
export async function sourceData(supabase: ViewProps["supabase"], rows: ViewRow[], withPubs = true): Promise<SourceData> {
  const top = rows.length > ROWS_MAX ? [...rows].sort(byImportance).slice(0, ROWS_MAX) : rows;
  const rowsById = new Map(top.map((r) => [r.id, r]));
  const { data: sources, error: e1 } = await fetchPaged<Source>((from, to) =>
    supabase.from("sources").select("id, name, kind, active, last_status, last_error, last_fetched_at, consecutive_errors, last_item_count, created_at").order("id").range(from, to),
  );
  const empty: SourceData = { pubs: [], byCluster: new Map(), editors: [], sources, perSource: new Map(), rowsById, read: top.length, error: true };
  if (e1) return empty;
  // Sans news (ou pour une vue qui n'a besoin que des sources), on s'arrête là
  if (!top.length || !withPubs) return { ...empty, error: false };
  const kindOf = new Map(sources.map((s) => [s.id, s]));
  type A = { cluster_id: number; published_at: string | null; first_seen_at: string; origin_name: string | null; mentions: { source_id: number; first_seen_at: string | null }[] | null };
  const best = new Map<string, Pub>();
  // Identité d'une rédaction : son nom complet (sans casse) ; le slug d'URL reçoit un suffixe en cas de collision
  const slugs = new Map<string, string>();
  const used = new Set<string>();
  const slugFor = (name: string) => {
    const id = name.toLocaleLowerCase("fr");
    let sl = slugs.get(id);
    if (!sl) {
      const root = slugOf(name).slice(0, 29);
      sl = root;
      for (let i = 2; used.has(sl); i++) sl = `${root}-${i}`;
      used.add(sl);
      slugs.set(id, sl);
    }
    return sl;
  };
  const perSource = new Map<number, number>();
  for (const part of chunks(top.map((r) => r.id))) {
    const { data, error } = await fetchPaged<A>((from, to) =>
      supabase.from("articles").select("cluster_id, published_at, first_seen_at, origin_name, mentions(source_id, first_seen_at)").in("cluster_id", part).order("id").range(from, to),
    );
    if (error) return empty;
    for (const a of data) {
      for (const m of a.mentions ?? []) {
        perSource.set(m.source_id, (perSource.get(m.source_id) ?? 0) + 1);
        const src = kindOf.get(m.source_id);
        if (!src || src.kind !== "rss") continue;
        const name = a.origin_name?.trim() || src.name;
        const seen = Date.parse(m.first_seen_at ?? a.first_seen_at);
        const pub = a.published_at ? Date.parse(a.published_at) : seen;
        // Une date de publication dans le futur (fuseau mal déclaré par le flux) est ramenée à l'entrée dans Pulse
        const dated = Number.isFinite(pub) && pub <= seen + H;
        const published = dated ? Math.min(pub, seen) : seen;
        const p: Pub = { cluster: a.cluster_id, editor: name, slug: slugFor(name), published, seen, dated, minute: minuteOfDay(published) };
        const key = `${p.cluster}|${p.slug}`;
        const cur = best.get(key);
        if (!cur) best.set(key, p);
        else {
          // Première publication datée, et première entrée dans Pulse, calculées séparément
          const firstSeen = Math.min(cur.seen, p.seen);
          if ((p.dated && !cur.dated) || (p.dated === cur.dated && p.published < cur.published)) best.set(key, { ...p, seen: firstSeen });
          else cur.seen = firstSeen;
        }
      }
    }
  }
  const pubs = [...best.values()];
  const byCluster = new Map<number, Pub[]>();
  const bySlug = new Map<string, Editor>();
  for (const p of pubs) {
    const g = byCluster.get(p.cluster);
    if (g) g.push(p);
    else byCluster.set(p.cluster, [p]);
    const e = bySlug.get(p.slug);
    if (e) e.pubs.push(p);
    else bySlug.set(p.slug, { slug: p.slug, name: p.editor, pubs: [p] });
  }
  for (const list of byCluster.values()) list.sort((a, b) => a.published - b.published || a.editor.localeCompare(b.editor, "fr"));
  const editors = [...bySlug.values()].sort((a, b) => b.pubs.length - a.pubs.length || a.name.localeCompare(b.name, "fr"));
  return { pubs, byCluster, editors, sources, perSource, rowsById, read: top.length, error: false };
}
const partial = (d: SourceData, rows: ViewRow[]) => (d.read < rows.length ? ` Calcul sur les ${d.read} news les plus importantes, sur ${rows.length}.` : "");
const failed = <Empty>Les sources n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
/** Reprises datées d'une news, de la plus ancienne à la plus récente, avec leur rang partagé en cas d'égalité */
function datedOf(ps: Pub[]) {
  const list = ps.filter((p) => p.dated);
  return list.map((p) => ({ p, rank: 1 + list.filter((q) => q.published < p.published).length }));
}
/** Heure ou heures les plus actives ; « aucune heure dominante » si toutes se valent */
function peakOf(hours: number[]) {
  const max = Math.max(...hours);
  const top = hours.flatMap((n, h) => (n === max ? [h] : []));
  return max === 0 ? "–" : top.length > 3 ? "aucune heure dominante" : top.map((h) => `${h} h`).join(", ");
}

/** Choix d'une rédaction par des pastilles (les plus actives) ; la rédaction active reste toujours affichée */
export function Picker({ label, list, current, href }: { label: string; list: Editor[]; current: Editor | undefined; href: (slug: string) => string }) {
  const shown = list.slice(0, 12);
  if (current && !shown.includes(current)) shown.unshift(current);
  return (
    <nav aria-label={label} className="flex flex-col gap-1.5">
      <span className="text-xs text-subtle">{label}</span>
      <span className="flex flex-wrap gap-1.5">
        {shown.map((e) => (
          <Link key={e.slug} href={href(e.slug)} aria-current={e === current ? "true" : undefined} className={chip(e === current)}>
            {e.name}
          </Link>
        ))}
      </span>
      {list.length > 12 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-xs text-subtle hover:text-fg">Toutes les rédactions ({list.length})</summary>
          <span className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
            {list.map((e) => (
              <Link key={e.slug} href={href(e.slug)} aria-current={e === current ? "true" : undefined} className={`py-1 ${e === current ? "font-semibold text-accent-fg" : "text-muted hover:text-fg"}`}>
                {e.name}
              </Link>
            ))}
          </span>
        </details>
      )}
    </nav>
  );
}
const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: r.category ? colorOf(r.category) : "var(--color-line-strong)" }} aria-hidden="true" />
        {title(r)}
      </span>
      {note && <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
    </Link>
  </li>
);

// 1. Duels de vitesse : sur leurs news communes, qui des deux rédactions publie en premier, et avec quel écart
export async function DuelsView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  if (d.editors.length < 2) return <Empty>Il faut au moins deux rédactions {scope} pour un duel.</Empty>;
  const A = d.editors.find((e) => e.slug === params.a) ?? d.editors[0];
  const B = d.editors.find((e) => e.slug === params.b && e !== A) ?? d.editors.find((e) => e !== A)!;
  const inB = new Map(B.pubs.filter((p) => p.dated).map((p) => [p.cluster, p]));
  const common = A.pubs.filter((p) => B.pubs.some((q) => q.cluster === p.cluster)).length;
  const duels = A.pubs
    .filter((p) => p.dated && inB.has(p.cluster) && d.rowsById.has(p.cluster))
    .map((pa) => {
      const pb = inB.get(pa.cluster)!;
      return { r: d.rowsById.get(pa.cluster)!, diff: pb.published - pa.published };
    })
    .sort((x, y) => byImportance(x.r, y.r));
  const aWins = duels.filter((x) => x.diff > 0).length;
  const bWins = duels.filter((x) => x.diff < 0).length;
  const ties = duels.length - aWins - bWins;
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Première rédaction" list={d.editors} current={A} href={(s) => viewHref(base, "duels", { a: s, b: B.slug === s ? undefined : B.slug })} />
      <Picker label="Seconde rédaction" list={d.editors.filter((e) => e !== A)} current={B} href={(s) => viewHref(base, "duels", { a: A.slug, b: s })} />
      <p className="m-0 text-sm text-muted">
        {A.name} et {B.name} ont {plural(common, "news")} en commun parmi les news classées {scope}
        {duels.length < common ? `, dont ${duels.length} où les deux déclarent leur heure de publication` : ""}. {A.name} publie en premier {aWins} fois, {B.name} {bWins} fois
        {ties ? `, au même horodatage ${ties} fois` : ""}.{partial(d, rows)}
      </p>
      {duels.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {duels.slice(0, 30).map((x) => (
            <NewsLine key={x.r.id} r={x.r} base={base} note={x.diff === 0 ? "même horodatage" : `${x.diff > 0 ? A.name : B.name} avant, de ${gap(Math.abs(x.diff))}`} />
          ))}
        </ul>
      ) : (
        <Empty>Aucune news commune à ces deux rédactions {scope}.</Empty>
      )}
    </div>
  );
}

// 2. Ticket de retard : pour chaque reprise, le délai après la première publication, puis le délai d'entrée dans Pulse
export async function TicketView({ supabase, rows, scope, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const stories = [...d.byCluster.entries()]
    .map(([id, ps]) => ({ id, ps: ps.filter((p) => p.dated) }))
    .filter(({ id, ps }) => ps.length >= 2 && d.rowsById.has(id))
    .map(({ id, ps }) => ({ r: d.rowsById.get(id)!, ps }))
    .sort((a, b) => byImportance(a.r, b.r))
    .slice(0, 8);
  const datedPubs = d.pubs.filter((p) => p.dated);
  const ingest = datedPubs.map((p) => p.seen - p.published);
  if (!d.pubs.length) return <Empty>Aucune reprise par la presse {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Pour les news importantes reprises par au moins deux rédactions {scope} : chaque reprise avec son retard sur la première publication, puis le temps mis à entrer dans Pulse (collecte toutes les heures).
        Délai médian d&apos;entrée dans Pulse : {ingest.length ? gap(median(ingest)) : "inconnu"}, sur les {datedPubs.length} reprises (sur {d.pubs.length}) dont le flux déclare l&apos;heure de publication.{partial(d, rows)}
      </p>
      {stories.length ? (
        stories.map(({ r, ps }) => (
          <section key={r.id} className="flex flex-col gap-2">
            <Link href={loupe(base, r.id)} className="font-serif text-lg font-semibold text-fg hover:text-accent">
              {title(r)}
            </Link>
            <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label={`Reprises de ${title(r)}`}>
              <table className="w-full min-w-[420px] border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    <th scope="col" className="py-1 pr-3 font-medium">Rédaction</th>
                    <th scope="col" className="py-1 pr-3 font-medium">Publication</th>
                    <th scope="col" className="py-1 font-medium">Entrée dans Pulse</th>
                  </tr>
                </thead>
                <tbody>
                  {ps.slice(0, 10).map((p, i) => (
                    <tr key={p.slug} className="border-t border-line">
                      <td className="py-1.5 pr-3 text-body">{p.editor}</td>
                      <td className="py-1.5 pr-3 tabular-nums text-muted">{i === 0 || p.published === ps[0].published ? "la première" : `+ ${gap(p.published - ps[0].published)}`}</td>
                      <td className="py-1.5 tabular-nums text-muted">+ {gap(p.seen - p.published)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ps.length > 10 && <p className="m-0 text-xs text-subtle">10 reprises affichées sur {ps.length}.</p>}
          </section>
        ))
      ) : (
        <Empty>Aucune news reprise par au moins deux rédactions {scope}.</Empty>
      )}
    </div>
  );
}

// 6. Binômes complémentaires : deux rédactions, trois listes (propres à l'une, à l'autre, communes)
export async function BinomesView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  if (d.editors.length < 2) return <Empty>Il faut au moins deux rédactions {scope}.</Empty>;
  const A = d.editors.find((e) => e.slug === params.a) ?? d.editors[0];
  const B = d.editors.find((e) => e.slug === params.b && e !== A) ?? d.editors.find((e) => e !== A)!;
  const setA = new Set(A.pubs.map((p) => p.cluster));
  const setB = new Set(B.pubs.map((p) => p.cluster));
  const pick = (ids: number[]) => ids.map((id) => d.rowsById.get(id)).filter((r): r is ViewRow => !!r).sort(byImportance);
  const lists = [
    { name: `Seulement ${A.name}`, items: pick([...setA].filter((id) => !setB.has(id))) },
    { name: "Les deux", items: pick([...setA].filter((id) => setB.has(id))) },
    { name: `Seulement ${B.name}`, items: pick([...setB].filter((id) => !setA.has(id))) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Première rédaction" list={d.editors} current={A} href={(s) => viewHref(base, "binomes", { a: s, b: B.slug === s ? undefined : B.slug })} />
      <Picker label="Seconde rédaction" list={d.editors.filter((e) => e !== A)} current={B} href={(s) => viewHref(base, "binomes", { a: A.slug, b: s })} />
      <p className="m-0 text-sm text-muted">
        Ce que l&apos;une publie et pas l&apos;autre (même si d&apos;autres rédactions la couvrent), et ce qu&apos;elles publient toutes les deux, parmi les news classées {scope}. Part commune :{" "}
        {setA.size + setB.size ? `${Math.round((lists[1].items.length / new Set([...setA, ...setB]).size) * 100)} %` : "–"} de leurs news réunies ; un binôme complémentaire en a peu.{partial(d, rows)}
      </p>
      <div className="grid gap-6 lg:grid-cols-3">
        {lists.map((l) => (
          <section key={l.name} className="flex min-w-0 flex-col">
            <TierTitle note={String(l.items.length)}>{l.name}</TierTitle>
            {l.items.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {l.items.slice(0, 10).map((r) => (
                  <NewsLine key={r.id} r={r} base={base} />
                ))}
              </ul>
            ) : (
              <p className="m-0 py-3 text-sm text-muted">Aucune news.</p>
            )}
            {l.items.length > 10 && <p className="m-0 pt-1 text-xs text-subtle">10 affichées sur {l.items.length}.</p>}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Rang d'arrivée de chaque rédaction sur les news reprises par au moins deux rédactions (1 = la première) */
function ranksOf(d: SourceData) {
  const ranks = new Map<string, number[]>();
  const lags = new Map<string, number[]>();
  const add = (m: Map<string, number[]>, k: string, v: number) => {
    const g = m.get(k);
    if (g) g.push(v);
    else m.set(k, [v]);
  };
  for (const ps of d.byCluster.values()) {
    const list = datedOf(ps);
    if (list.length < 2) continue;
    const first = list[0].p.published;
    for (const { p, rank } of list) {
      add(ranks, p.slug, rank);
      if (p.published > first) add(lags, p.slug, p.published - first);
    }
  }
  return { ranks, lags };
}

// 11. Tableau de bord des sources : articles, affaires majeures couvertes, rang moyen d'arrivée
export async function TableauSourcesView({ supabase, rows, scope, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  if (!d.editors.length) return <Empty>Aucune reprise par la presse {scope}.</Empty>;
  const { ranks } = ranksOf(d);
  const lines = d.editors.map((e) => {
    const rs = ranks.get(e.slug) ?? [];
    return { e, news: e.pubs.length, major: e.pubs.filter((p) => d.rowsById.get(p.cluster)?.m === "majeure").length, rank: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null, shared: rs.length };
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Une ligne par rédaction {scope} : les news qu&apos;elle a publiées, celles qui sont des affaires majeures, et son rang moyen d&apos;arrivée sur les news partagées avec d&apos;autres rédactions (1 = toujours la première, rang partagé en cas d&apos;égalité ; heures de publication déclarées seulement). Le rang dépend aussi du nombre de concurrentes.{partial(d, rows)}
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Tableau des rédactions, défilable">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <caption className="sr-only">Rédactions {scope}</caption>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">Rédaction</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">News</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Majeures</th>
              <th scope="col" className="py-1.5 text-right font-medium">Rang moyen (news partagées)</th>
            </tr>
          </thead>
          <tbody>
            {lines.slice(0, 40).map((l) => (
              <tr key={l.e.slug} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                  <Link href={viewHref(base, "carte-source", { a: l.e.slug })} className="text-body hover:text-fg">
                    {l.e.name}
                  </Link>
                </th>
                <td className="py-1.5 pr-3 text-right tabular-nums text-body">{l.news}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums text-body">{l.major}</td>
                <td className="py-1.5 text-right tabular-nums text-muted">{l.rank == null ? "–" : `${l.rank.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} (sur ${l.shared})`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lines.length > 40 && <p className="m-0 text-xs text-subtle">40 rédactions affichées sur {lines.length}, les plus actives d&apos;abord.</p>}
    </div>
  );
}

// 12. Premiers sur l'info : qui publie en premier sur les news reprises par au moins trois rédactions
export async function PremiersView({ supabase, rows, scope, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const big = [...d.byCluster.entries()].map(([id, ps]) => [id, datedOf(ps)] as const).filter(([id, ps]) => ps.length >= 3 && d.rowsById.has(id));
  if (!big.length) return <Empty>Aucune news reprise par au moins trois rédactions {scope}.</Empty>;
  const firsts = new Map<string, { name: string; ids: number[] }>();
  const present = new Map<string, number>();
  let shared = 0;
  for (const [id, ps] of big) {
    const co = ps.filter((x) => x.rank === 1);
    if (co.length > 1) shared++;
    for (const { p } of co) {
      const f = firsts.get(p.slug);
      if (f) f.ids.push(id);
      else firsts.set(p.slug, { name: p.editor, ids: [id] });
    }
    for (const { p } of ps) present.set(p.slug, (present.get(p.slug) ?? 0) + 1);
  }
  const list = [...firsts.entries()].sort((a, b) => b[1].ids.length - a[1].ids.length || a[1].name.localeCompare(b[1].name, "fr"));
  const max = list[0][1].ids.length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Sur les {plural(big.length, "news")} reprises par au moins trois rédactions {scope} (heures de publication déclarées), les rédactions qui ont publié au moins une fois en premier : « 5 fois sur 12 » veut dire première sur 5 des 12 news où elle était présente.
        La barre compare les nombres de premières.{shared ? ` ${plural(shared, "news")} ont plusieurs premières au même horodatage, comptées pour chacune.` : ""}{partial(d, rows)}
      </p>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {list.slice(0, 20).map(([slug, x], i) => {
          const r = x.ids.map((id) => d.rowsById.get(id)!).sort(byImportance)[0];
          return (
            <li key={slug} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-body">
                  <span className="mr-2 tabular-nums text-subtle">{i + 1}.</span>
                  {x.name}
                </span>
                <span className="shrink-0 tabular-nums text-muted">
                  {x.ids.length} fois sur {present.get(slug)}
                </span>
              </span>
              <span className="h-2 rounded-full bg-line" aria-hidden="true">
                <span className="block h-2 rounded-full bg-accent" style={{ width: `${(x.ids.length / max) * 100}%` }} />
              </span>
              <Link href={loupe(base, r.id)} className="text-xs text-subtle hover:text-fg">
                par exemple : {title(r)}
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// 13. Suiveurs : les rédactions classées par délai médian après la première publication
export async function SuiveursView({ supabase, rows, scope, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const { lags } = ranksOf(d);
  const list = [...lags.entries()]
    .filter(([, xs]) => xs.length >= 3)
    .map(([slug, xs]) => ({ e: d.editors.find((e) => e.slug === slug)!, m: median(xs), n: xs.length }))
    .sort((a, b) => a.m - b.m || b.n - a.n);
  if (!list.length) return <Empty>Aucune rédaction n&apos;a suivi au moins trois fois une autre rédaction {scope}.{partial(d, rows)}</Empty>;
  const max = Math.max(...list.map((x) => x.m), 1);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Quand une rédaction n&apos;est pas la première sur une news, combien de temps après la première publie-t-elle ? Délai médian {scope} (heures déclarées, égalités exclues), pour les rédactions qui ont suivi au moins trois fois ; les délais portent sur des news différentes d&apos;une rédaction à l&apos;autre.{partial(d, rows)}
      </p>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {list.slice(0, 30).map((x) => (
          <li key={x.e.slug} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[minmax(0,1fr)_auto]">
            <Link href={viewHref(base, "carte-source", { a: x.e.slug })} className="break-words text-body hover:text-fg sm:truncate">
              {x.e.name}
            </Link>
            <span className="h-2 rounded-full bg-line max-sm:order-last max-sm:col-span-2" aria-hidden="true">
              <span className="block h-2 rounded-full bg-accent/70" style={{ width: `${Math.max(2, (x.m / max) * 100)}%` }} />
            </span>
            <span className="tabular-nums text-muted">
              {gap(x.m)} <span className="text-xs text-subtle">({x.n} fois)</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 14. Ce que je perds sans elle : les news qu'une seule rédaction a publiées
export async function SansElleView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const solo = new Map<string, number[]>();
  for (const [id, ps] of d.byCluster) {
    if (ps.length !== 1 || !d.rowsById.has(id)) continue;
    const g = solo.get(ps[0].slug);
    if (g) g.push(id);
    else solo.set(ps[0].slug, [id]);
  }
  if (!solo.size) return <Empty>Aucune news n&apos;a été publiée par une seule rédaction {scope}.{partial(d, rows)}</Empty>;
  const ranked = d.editors.filter((e) => solo.has(e.slug)).sort((a, b) => solo.get(b.slug)!.length - solo.get(a.slug)!.length);
  const cur = d.editors.find((e) => e.slug === params.a) ?? ranked[0];
  const items = (solo.get(cur.slug) ?? []).map((id) => d.rowsById.get(id)!).sort(byImportance);
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Rédaction" list={ranked} current={cur} href={(s) => viewHref(base, "sans-elle", { a: s })} />
      <p className="m-0 text-sm text-muted">
        Les news classées {scope} où {cur.name} est la seule rédaction observée parmi la presse suivie (un post X ou une discussion peut aussi les avoir apportées). {plural(items.length, "news")} sur{" "}
        {plural(cur.pubs.length, "news")} publiées par {cur.name}.{partial(d, rows)}
      </p>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {items.slice(0, 30).map((r) => (
            <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
          ))}
          {items.length > 30 && <li className="pt-2 text-xs text-subtle">30 affichées sur {items.length}.</li>}
        </ul>
      ) : (
        <Empty>{cur.name} n&apos;est la seule rédaction observée sur aucune news {scope}.</Empty>
      )}
    </div>
  );
}

// 15. Carte de visite d'une source : thèmes, rythme, part de news qui comptent, ton taux d'intéressant
export async function CarteSourceView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  const periodH = base.periode === "1h" ? 1 : base.periode === "4h" ? 4 : base.periode === "6h" ? 6 : base.periode === "12h" ? 12 : base.periode === "72h" ? 72 : base.periode === "7j" ? 168 : 24;
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  if (!d.editors.length) return <Empty>Aucune reprise par la presse {scope}.</Empty>;
  const e = d.editors.find((x) => x.slug === params.a) ?? d.editors[0];
  const items = e.pubs.map((p) => d.rowsById.get(p.cluster)).filter((r): r is ViewRow => !!r);
  const themes = new Map<string, number>();
  for (const r of items) themes.set(r.category ?? "", (themes.get(r.category ?? "") ?? 0) + 1);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const p of e.pubs) hours[Math.floor(p.minute / 60)]++;
  const peak = peakOf(hours);
  const days = periodH / 24;
  const strong = items.filter((r) => r.m !== "mineure").length;
  const rated = items.filter((r) => r.verdict != null);
  const liked = rated.filter((r) => r.verdict === 1).length;
  const Stat = ({ k, v, note }: { k: string; v: string; note?: string }) => (
    <div className="flex flex-col gap-0.5 rounded-xl border border-line p-3">
      <dt className="text-xs text-subtle">{k}</dt>
      <dd className="m-0 font-serif text-2xl font-semibold tabular-nums text-fg">{v}</dd>
      {note && <dd className="m-0 text-xs text-muted">{note}</dd>}
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Rédaction" list={d.editors} current={e} href={(s) => viewHref(base, "carte-source", { a: s })} />
      <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat k="News publiées" v={String(items.length)} note={days >= 2 ? `${(items.length / days).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} par jour sur la période` : scope} />
        <Stat k="Heure la plus active" v={peak} note="heure de Dubaï" />
        <Stat k="Majeures ou notables" v={items.length ? `${Math.round((strong / items.length) * 100)} %` : "–"} note={`${strong} sur ${items.length}`} />
        <Stat k="Ton taux de « Plus comme ça »" v={rated.length ? `${Math.round((liked / rated.length) * 100)} %` : "–"} note={rated.length ? `${liked} sur ${plural(rated.length, "avis")}` : "aucun avis donné"} />
      </dl>
      <section className="flex flex-col gap-2">
        <TierTitle note={scope}>Thèmes</TierTitle>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {[...themes.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([slug, n]) => (
              <li key={slug || "none"} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[minmax(0,1fr)_auto]">
                <span className="truncate text-body">{cats.find((c) => c.slug === slug)?.name ?? "Non classé"}</span>
                <span className="h-2 rounded-full bg-line max-sm:hidden" aria-hidden="true">
                  <span className="block h-2 rounded-full" style={{ width: `${(n / items.length) * 100}%`, background: slug ? colorOf(slug) : "var(--color-line-strong)" }} />
                </span>
                <span className="tabular-nums text-muted">{n}</span>
              </li>
            ))}
        </ul>
      </section>
      <section className="flex flex-col">
        <TierTitle note={String(items.length)}>Ses news les plus importantes</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {[...items]
            .sort(byImportance)
            .slice(0, 10)
            .map((r) => (
              <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
            ))}
        </ul>
      </section>
      <p className="m-0 text-xs text-subtle">Calculé sur les news classées {scope} (les news masquées par l&apos;IA ne sont pas comptées).{partial(d, rows)}</p>
    </div>
  );
}

// 16. Sources endormies : en panne, désactivées, muettes
export async function EndormiesView({ supabase, rows }: ViewProps) {
  const d = await sourceData(supabase, rows, false);
  if (d.error) return failed;
  const KIND: Record<string, string> = { rss: "flux", x: "compte X", hn: "Hacker News", reddit: "Reddit", arxiv: "arXiv", github: "GitHub", hf_models: "Hugging Face", hf_papers: "Hugging Face" };
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "jamais");
  const broken = d.sources.filter((s) => s.active && ((s.consecutive_errors ?? 0) > 0 || (s.last_status != null && s.last_status !== "ok" && (s.last_error ?? "").trim() !== ""))).sort((a, b) => (b.consecutive_errors ?? 0) - (a.consecutive_errors ?? 0));
  const off = d.sources.filter((s) => !s.active).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  // Muette : la dernière collecte a réussi mais le flux était vide (diagnostic de collecte, indépendant de la période)
  const silent = d.sources.filter((s) => s.active && !broken.includes(s) && s.last_item_count === 0).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const groups = [
    { name: "En panne", note: "la dernière collecte a échoué", list: broken, detail: (s: Source) => `${plural(s.consecutive_errors ?? 0, "échec")} de suite · ${(s.last_error ?? "erreur sans message").slice(0, 140)}` },
    { name: "Désactivées", note: "retirées ou mises en pause (le motif n'est pas enregistré)", list: off, detail: (s: Source) => `dernière collecte : ${when(s.last_fetched_at)}` },
    { name: "Muettes", note: "actives, sans erreur, mais flux vide à la dernière collecte", list: silent, detail: (s: Source) => `dernière collecte : ${when(s.last_fetched_at)}` },
  ];
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        Les sources qui n&apos;apportent rien en ce moment, d&apos;après leur dernière collecte : en panne (avec l&apos;erreur), désactivées et muettes. Sur {plural(d.sources.length, "source")} au total, tous types confondus ; ne dépend pas de la période choisie.
      </p>
      {groups.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={`${g.list.length} · ${g.note}`}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 60).map((s) => (
                <li key={s.id} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0">
                  <span className="text-sm text-body">
                    {s.name} <span className="text-xs text-subtle">· {KIND[s.kind] ?? s.kind}</span>
                  </span>
                  <span className="break-words text-xs text-muted">{g.detail(s)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">Aucune.</p>
          )}
          {g.list.length > 60 && <p className="m-0 pt-1 text-xs text-subtle">60 affichées sur {g.list.length}.</p>}
        </section>
      ))}
    </div>
  );
}

// 20. Exclusivités devenues majeures : une seule rédaction l'a eue d'abord, puis l'affaire est devenue majeure
export async function ExclusivitesView({ supabase, rows, scope, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const LEAD = H;
  const list = [...d.byCluster.entries()]
    .map(([id, ps]) => ({ r: d.rowsById.get(id), ps }))
    .map(({ r, ps }) => ({ r, ps: ps.filter((p) => p.dated) }))
    .filter((x): x is { r: ViewRow; ps: Pub[] } => !!x.r && x.r.m === "majeure" && x.ps.length >= 2 && x.ps[1].published - x.ps[0].published >= LEAD)
    .sort((a, b) => b.ps[1].published - b.ps[0].published - (a.ps[1].published - a.ps[0].published));
  if (!list.length) return <Empty>Aucune news majeure {scope} n&apos;a eu une heure d&apos;avance sur la deuxième rédaction observée.{partial(d, rows)}</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les news majeures {scope} où la première rédaction observée avait au moins une heure d&apos;avance sur la deuxième (heures de publication déclarées) : qui, de combien, et combien de rédactions ont suivi.
        {list.length > 25 ? ` 25 affichées sur ${list.length}.` : ""}{partial(d, rows)}
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 25).map(({ r, ps }) => (
          <NewsLine key={r.id} r={r} base={base} note={`${ps[0].editor}, ${gap(ps[1].published - ps[0].published)} d'avance · ${ps.length - 1} ont suivi`} />
        ))}
      </ul>
    </div>
  );
}

// 22. Horaires des sources : un trait par article, aux heures de Dubaï
export async function HorairesView({ supabase, rows, scope }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const list = d.editors.filter((e) => e.pubs.length >= 2).slice(0, 25);
  if (!list.length) return <Empty>Pas assez d&apos;articles par rédaction {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Une ligne par rédaction (les 25 plus actives {scope}), un trait par news publiée, à son heure de publication (heure de Dubaï) ; les jours sont superposés. On voit qui publie la nuit, qui le matin.{partial(d, rows)}
      </p>
      <div className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-x-3 gap-y-1.5 text-sm max-sm:grid-cols-1">
        <span className="max-sm:hidden" />
        <span className="relative h-4 text-[10px] text-subtle" aria-hidden="true">
          {[0, 6, 12, 18].map((h) => (
            <span key={h} className="absolute" style={{ left: `${(h / 24) * 100}%` }}>
              {h} h
            </span>
          ))}
        </span>
        {list.map((e) => {
          const hours = Array.from({ length: 24 }, () => 0);
          for (const p of e.pubs) hours[Math.floor(p.minute / 60)]++;
          const bands = [0, 6, 12, 18].map((h) => hours.slice(h, h + 6).reduce((a, b) => a + b, 0));
          const minutes = [...new Set(e.pubs.map((p) => Math.round(p.minute / 5) * 5))];
          return (
            <div key={e.slug} className="contents">
              <span className="break-words text-body max-sm:pt-2 sm:truncate" title={e.name}>
                {e.name}
              </span>
              <span className="relative h-6 rounded bg-line/40" role="img" aria-label={`${e.name} : ${plural(e.pubs.length, "news")} ; nuit (0-6 h) ${bands[0]}, matin ${bands[1]}, après-midi ${bands[2]}, soir ${bands[3]} ; pic : ${peakOf(hours)}`}>
                {[6, 12, 18].map((h) => (
                  <span key={h} className="absolute inset-y-0 w-px bg-line" style={{ left: `${(h / 24) * 100}%` }} aria-hidden="true" />
                ))}
                {minutes.map((m) => (
                  <span key={m} className="absolute inset-y-1 w-0.5 rounded-full bg-accent/80" style={{ left: `${(Math.min(m, 1439) / 1440) * 100}%` }} aria-hidden="true" />
                ))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 25. Mur des sources : une case par source, rangée par type, plus vive quand elle a beaucoup apporté
export async function MurSourcesView({ supabase, rows, scope }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  const KIND: [string, string][] = [
    ["rss", "Flux de presse et blogs"],
    ["x", "Comptes X"],
    ["hn", "Hacker News"],
    ["reddit", "Reddit"],
    ["hf_papers", "Hugging Face, papiers"],
    ["hf_models", "Hugging Face, modèles"],
    ["arxiv", "arXiv"],
    ["github", "GitHub"],
  ];
  const active = d.sources.filter((s) => s.active);
  const max = Math.max(1, ...active.map((s) => d.perSource.get(s.id) ?? 0));
  const known = new Set(KIND.map(([k]) => k));
  const groups = [...KIND, ...[...new Set(active.map((s) => s.kind))].filter((k) => !known.has(k)).map((k) => [k, k] as [string, string])]
    .map(([k, name]) => ({ k, name, list: active.filter((s) => s.kind === k).sort((a, b) => (d.perSource.get(b.id) ?? 0) - (d.perSource.get(a.id) ?? 0) || a.name.localeCompare(b.name, "fr")) }))
    .filter((g) => g.list.length);
  if (!groups.length) return <Empty>Aucune source active.</Empty>;
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        Une case par source active, rangée par type. Plus la case est vive, plus la source a apporté de reprises (un article vu par cette source) aux news classées {scope} ; le chiffre donne ce nombre. Les cases éteintes n&apos;ont rien apporté à ces news.{partial(d, rows)}
      </p>
      {groups.map((g) => {
        const lit = g.list.filter((s) => d.perSource.get(s.id)).length;
        return (
          <section key={g.k} className="flex flex-col gap-2">
            <TierTitle note={`${lit} sur ${g.list.length} ont apporté au moins une reprise`}>{g.name}</TierTitle>
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-1.5 p-0">
              {g.list.map((s) => {
                const n = d.perSource.get(s.id) ?? 0;
                return (
                  <li
                    key={s.id}
                    className={`flex min-h-12 flex-col justify-between rounded-md border px-2 py-1.5 text-xs ${n ? "border-accent/30 text-fg" : "border-line text-subtle"}`}
                    style={n ? { background: `rgb(240 188 112 / ${0.06 + (Math.sqrt(n) / Math.sqrt(max)) * 0.34})` } : undefined}
                  >
                    <span className="line-clamp-2 break-words" title={s.name}>
                      {s.name}
                    </span>
                    <span className="tabular-nums">{n ? plural(n, "reprise") : "rien"}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// 26. Source par sujet : une grille rédaction par sujet suivi ; la case compte les news
export async function SourceSujetView({ supabase, rows, scope }: ViewProps) {
  const { data: topics, error } = await fetchPaged<{ id: number; name: string }>((from, to) => supabase.from("topics").select("id, name").order("name").order("id").range(from, to));
  if (error) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  if (!topics.length) return <Empty>Tu ne suis encore aucun sujet : crée-en dans Réglages.</Empty>;
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const d = await sourceData(supabase, rows);
  if (d.error) return failed;
  if (!d.editors.length) return <Empty>Aucune news {scope} n&apos;a été publiée par la presse suivie.</Empty>;
  const tagged = new Map<number, number[]>();
  for (const part of chunks([...d.rowsById.keys()])) {
    const { data, error: e } = await fetchPaged<{ cluster_id: number; topic_id: number }>((from, to) =>
      supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to),
    );
    if (e) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
    for (const row of data) {
      const g = tagged.get(row.cluster_id);
      if (g) g.push(row.topic_id);
      else tagged.set(row.cluster_id, [row.topic_id]);
    }
  }
  const editors = d.editors.slice(0, 20);
  const col = new Map(topics.map((tp, j) => [tp.id, j]));
  const grid = editors.map((e) => {
    const cells = topics.map(() => 0);
    for (const p of e.pubs) for (const tid of tagged.get(p.cluster) ?? []) if (col.has(tid)) cells[col.get(tid)!]++;
    return { e, cells };
  });
  const max = Math.max(1, ...grid.flatMap((g) => g.cells));
  // En-tête : news distinctes du sujet publiées par au moins une des rédactions affichées
  const shown = new Set(editors.flatMap((e) => e.pubs.map((p) => p.cluster)));
  const total = topics.map((tp) => [...shown].filter((id) => tagged.get(id)?.includes(tp.id)).length);
  if (!total.some(Boolean)) return <Empty>Aucune news de tes sujets suivis {scope} n&apos;a été publiée par les 20 rédactions les plus actives.{partial(d, rows)}</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour les 20 rédactions les plus actives {scope}, le nombre de news de chacun de tes sujets suivis qu&apos;elles ont publiées ; sous le nom du sujet, ses news distinctes publiées par au moins l&apos;une d&apos;elles. Une colonne vide signale un sujet peu couvert par ces rédactions.{partial(d, rows)}
      </p>
      <div className="w-full overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label="Grille rédactions et sujets, défilable">
        <table className="border-collapse text-sm" style={{ minWidth: `${11 + topics.length * 5.5}rem` }}>
          <caption className="sr-only">News par rédaction et par sujet suivi {scope}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-bg p-2 text-left text-xs font-medium text-subtle">
                Rédaction
              </th>
              {topics.map((tp, j) => (
                <th key={tp.id} scope="col" className="w-[5.5rem] p-2 text-center text-xs font-medium text-subtle">
                  <span className="line-clamp-2">{tp.name}</span>
                  <span className="block tabular-nums text-[10px]">{total[j]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((g) => (
              <tr key={g.e.slug} className="border-t border-line">
                <th scope="row" className="sticky left-0 max-w-[11rem] truncate bg-bg p-2 text-left font-normal text-body" title={g.e.name}>
                  {g.e.name}
                </th>
                {g.cells.map((n, j) => (
                  <td key={topics[j].id} className="p-1 text-center">
                    <span className={`block rounded py-1.5 tabular-nums ${n ? "text-fg" : "text-subtle"}`} style={n ? { background: `rgb(240 188 112 / ${0.08 + (n / max) * 0.4})` } : undefined}>
                      {n}
                    </span>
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

