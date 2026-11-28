/**
 * Vues du lot 5 : liens et acteurs (galeries 3 et 4). Composants serveur, à partir des news classées de la période.
 * Les acteurs sont reconnus en mot entier dans le titre français ; les réglages passent par l'URL (listes fermées).
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { ACTORS, at, dayLabel, dayOf, dossiersOf, dur, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const frame = "overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]";
const rowLink = "flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg";
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const tag = "inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-0.5 text-xs text-muted";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const loupeDossier = (base: ViewBase, id: number) => viewHref(base, "loupe", { dossier: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Non classé";
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;

/** Acteurs suivis : les grandes entreprises de « Jours de silence », plus d'autres acteurs fréquents de l'IA et de la robotique */
type Actor = { slug: string; name: string; sym: string; test: (title: string) => boolean };
const slugOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const SYM: Record<string, string> = { OpenAI: "Oa", Anthropic: "An", Google: "Go", Meta: "Me", Microsoft: "Ms", Nvidia: "Nv", Apple: "Ap", xAI: "Xa", Mistral: "Mi", Amazon: "Am", DeepSeek: "Ds", "Chine (labos)": "Cn" };
const EXTRA: [string, string, string][] = [
  ["Perplexity", "Pe", "Perplexity"],
  ["Hugging Face", "Hf", "Hugging Face"],
  ["Samsung", "Sa", "Samsung"],
  ["Tesla", "Te", "Tesla|Optimus"],
  ["Figure AI", "Fi", "Figure AI|Figure 0\\d"],
  ["Boston Dynamics", "Bd", "Boston Dynamics"],
  ["AMD", "Ad", "AMD"],
  ["Intel", "In", "Intel"],
  ["TSMC", "Ts", "TSMC"],
  ["SoftBank", "Sb", "SoftBank"],
  ["Union européenne", "Ue", "UE|Union européenne|Commission européenne|AI Act|Bruxelles"],
  ["Gouvernement américain", "Us", "Maison-Blanche|Maison Blanche|Trump|Congrès américain|Pentagone"],
];
export const WIDE_ACTORS: Actor[] = [
  ...ACTORS.map(([name, test]) => ({ slug: slugOf(name), name, sym: SYM[name] ?? name.slice(0, 2), test })),
  ...EXTRA.map(([name, sym, alts]) => {
    const re = word(alts);
    return { slug: slugOf(name), name, sym, test: (x: string) => re.test(x) };
  }),
];
const actorsOf = (r: ViewRow) => WIDE_ACTORS.filter((a) => a.test(r.title_fr ?? ""));
/** Acteurs présents dans la période, du plus cité au moins cité, avec leurs news */
function presentActors(rows: ViewRow[]) {
  return WIDE_ACTORS.map((a) => ({ ...a, hits: rows.filter((r) => a.test(r.title_fr ?? "")).sort(byImportance) }))
    .filter((a) => a.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length || RANK_SUM(b.hits) - RANK_SUM(a.hits));
}
const RANK_SUM = (xs: ViewRow[]) => xs.reduce((s, r) => s + RANK[r.m], 0);

/** Mots des titres en minuscules, sans les mots-outils ni les acteurs, pour rapprocher des news */
const STOP = new Set(
  "avec sans pour dans sous selon après avant entre contre vers chez lors depuis pendant comme mais plus moins très tout tous toute toutes cette ceux celle celles leur leurs nous vous elle elles sont sera seront était avoir être fait faire font peut veut doit nouveau nouvelle nouveaux nouvelles premier première premiers premières grand grande grands grandes autre autres encore aussi même déjà alors ainsi dont quand comment pourquoi quel quelle quels quelles annonce annoncé annonces lance lancé lancement milliards millions dollars euros ans jour jours semaine mois année "
    .concat(" intelligence artificielle modèle modèles outil outils nouvel selon face peuvent pourrait pourraient devrait veulent permet permettre contre après limite limites version versions plusieurs toujours")
    .split(" "),
);
const ACTOR_WORDS = new Set(WIDE_ACTORS.flatMap((a) => a.name.toLowerCase().split(/\s+/)));
function wordsOf(r: ViewRow) {
  const out = new Set<string>();
  for (const w of (r.title_fr ?? "").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]*[\p{L}\p{N}]/gu) ?? []) {
    if (w.length < 5 || STOP.has(w) || ACTOR_WORDS.has(w) || /^\d+$/.test(w) || WIDE_ACTORS.some((a) => a.test(w))) continue;
    out.add(w);
  }
  return out;
}
/** Index des mots : pour chaque mot, les news qui l'emploient */
function wordIndex(rows: ViewRow[]) {
  const words = new Map<number, Set<string>>();
  const index = new Map<string, ViewRow[]>();
  for (const r of rows) {
    const ws = wordsOf(r);
    words.set(r.id, ws);
    for (const w of ws) {
      const g = index.get(w);
      if (g) g.push(r);
      else index.set(w, [r]);
    }
  }
  return { words, index };
}

function NewsLine({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={loupe(base, r.id)} className={rowLink}>
        <span className="flex min-w-0 items-baseline gap-2">
          <Dot slug={r.category} />
          <span className="min-w-0">{title(r)}</span>
        </span>
        <span className="shrink-0 text-xs text-subtle">{note ?? <MagnitudeBadge m={r.m} />}</span>
      </Link>
    </li>
  );
}

// 1. Graphe des acteurs : les acteurs à gauche, les dossiers à droite, un trait par news qui les relie
export function GrapheActeursView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .map((d) => ({ ...d, heft: d.items.reduce((s, i) => s + i.heft, 0) }))
    .sort((a, b) => b.heft - a.heft);
  const actors = presentActors(rows.filter((r) => r.dossier_id != null)).slice(0, 8);
  const top = ds.filter((d) => actors.some((a) => d.items.some((i) => a.test(i.title_fr ?? "")))).slice(0, 8);
  if (!actors.length || !top.length) return <Empty>Aucun acteur reconnu dans les dossiers {scope}.</Empty>;
  const links = actors.flatMap((a, i) => top.map((d, j) => ({ i, j, k: d.items.filter((x) => a.test(x.title_fr ?? "")).length, d, a })).filter((l) => l.k > 0));
  const gap = 34;
  const h = Math.max(actors.length, top.length) * gap + 16;
  const ya = (i: number) => 20 + i * gap + ((Math.max(actors.length, top.length) - actors.length) * gap) / 2;
  const yd = (j: number) => 20 + j * gap + ((Math.max(actors.length, top.length) - top.length) * gap) / 2;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les acteurs les plus cités dans les dossiers {scope}, reliés aux plus gros dossiers. L&apos;épaisseur du trait compte les news du dossier qui nomment l&apos;acteur.</p>
      <div className={frame}>
        <svg viewBox={`0 0 360 ${h}`} className="mx-auto block h-auto w-full max-w-[600px]" role="img" aria-label="Graphe des acteurs et des dossiers, détaillé dans la liste qui suit">
          {links.map((l) => (
            <line key={`${l.i}-${l.j}`} x1="96" y1={ya(l.i)} x2="196" y2={yd(l.j)} stroke={l.d.category ? colorOf(l.d.category) : "#8a8f98"} strokeOpacity="0.55" strokeWidth={Math.min(1 + l.k, 6)} />
          ))}
          {actors.map((a, i) => (
            <g key={a.slug}>
              <circle cx="96" cy={ya(i)} r="4" className="fill-accent" />
              <text x="88" y={ya(i) + 4} textAnchor="end" className="fill-fg font-serif text-[12px] font-semibold">
                {a.name}
              </text>
            </g>
          ))}
          {top.map((d, j) => (
            <g key={d.id}>
              <circle cx="196" cy={yd(j)} r="4" fill={d.category ? colorOf(d.category) : "#8a8f98"} />
              <text x="204" y={yd(j) + 4} className="fill-body text-[10.5px]">
                {short(d.name, 28)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <section className="flex flex-col">
        <TierTitle>En clair</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {actors.map((a) => {
            const mine = links.filter((l) => l.a.slug === a.slug).sort((x, y) => y.k - x.k);
            return (
              <li key={a.slug} className="flex flex-col gap-1.5 border-b border-line py-3 last:border-b-0 md:flex-row md:items-baseline md:gap-4">
                <span className="w-40 shrink-0 font-serif text-base font-semibold text-fg">{a.name}</span>
                <span className="flex flex-wrap gap-1.5">
                  {mine.length ? (
                    mine.map((l) => (
                      <Link key={l.d.id} href={loupeDossier(base, l.d.id)} className={`${tag} hover:text-fg`}>
                        <Dot slug={l.d.category} />
                        {short(l.d.name, 40)} · {l.k}
                      </Link>
                    ))
                  ) : (
                    <span className="text-xs text-subtle">Absent des 8 plus gros dossiers</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

// 2. Qui côtoie qui : une grille acteur par acteur, la case compte les news qui les citent tous les deux
export function CotoieView({ rows, scope, base }: ViewProps) {
  const actors = presentActors(rows).slice(0, 8);
  if (actors.length < 2) return <Empty>Pas assez d&apos;acteurs reconnus {scope} pour les croiser.</Empty>;
  const both = (a: (typeof actors)[number], b: (typeof actors)[number]) => a.hits.filter((r) => b.test(r.title_fr ?? ""));
  const pairs = actors.flatMap((a, i) => actors.slice(i + 1).map((b) => ({ a, b, news: both(a, b) }))).filter((p) => p.news.length).sort((x, y) => y.news.length - x.news.length);
  const max = Math.max(1, ...pairs.map((p) => p.news.length));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les 8 acteurs les plus cités {scope}. Chaque case compte les news dont le titre nomme les deux à la fois ; plus elle est vive, plus ils vont ensemble.</p>
      <div className="relative w-full overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <caption className="sr-only">Nombre de news qui citent deux acteurs à la fois {scope}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-bg p-2" />
              {actors.map((a) => (
                <th key={a.slug} scope="col" className="p-2 text-center text-xs font-semibold text-muted" title={a.name}>
                  <span aria-hidden="true">{a.sym}</span>
                  <span className="sr-only">{a.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {actors.map((a) => (
              <tr key={a.slug} className="border-t border-line">
                <th scope="row" className="sticky left-0 bg-bg p-2 text-left font-serif font-semibold text-fg">
                  {a.name}
                </th>
                {actors.map((b) => {
                  if (a.slug === b.slug) return <td key={b.slug} className="p-1" aria-label="même acteur" />;
                  const n = both(a, b).length;
                  return (
                    <td key={b.slug} className="p-1 text-center">
                      {n ? (
                        <Link href={viewHref(base, "chemin", { a: a.slug, b: b.slug })} className="flex h-9 items-center justify-center rounded-md font-semibold tabular-nums text-fg hover:ring-1 hover:ring-accent" style={{ background: `rgb(240 188 112 / ${0.12 + (n / max) * 0.55})` }} aria-label={`${a.name} et ${b.name} : ${plural(n, "news")}`}>
                          {n}
                        </Link>
                      ) : (
                        <span className="flex h-9 items-center justify-center rounded-md bg-line/40 text-subtle" aria-label={`${a.name} et ${b.name} : aucune news`}>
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
      {pairs.length > 0 && (
        <section className="flex flex-col">
          <TierTitle>Les duos les plus fréquents</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {pairs.slice(0, 5).map((p) => (
              <NewsLine key={`${p.a.slug}-${p.b.slug}`} r={p.news.sort(byImportance)[0]} base={base} note={`${p.a.name} + ${p.b.name} · ${plural(p.news.length, "news")}`} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// 3. Chemin entre deux acteurs : le plus court chemin, news par news (même news ou même dossier)
export function CheminView({ rows, dossiers, scope, params, base }: ViewProps) {
  const actors = presentActors(rows);
  if (actors.length < 2) return <Empty>Pas assez d&apos;acteurs reconnus {scope} pour chercher un chemin.</Empty>;
  const a = actors.find((x) => x.slug === params.a) ?? actors[0];
  const b = actors.find((x) => x.slug === params.b && x.slug !== a.slug) ?? actors.find((x) => x.slug !== a.slug)!;
  // Une arête quand deux acteurs sont nommés dans la même news, ou dans deux news du même dossier
  type Edge = { via: "news"; r: ViewRow } | { via: "dossier"; r1: ViewRow; r2: ViewRow; name: string };
  const edge = (x: (typeof actors)[number], y: (typeof actors)[number]): Edge | null => {
    const same = x.hits.filter((r) => y.test(r.title_fr ?? ""));
    if (same.length) return { via: "news", r: same.sort(byImportance)[0] };
    for (const r1 of x.hits) {
      if (r1.dossier_id == null) continue;
      const r2 = y.hits.find((r) => r.dossier_id === r1.dossier_id);
      if (r2) return { via: "dossier", r1, r2, name: dossiers.get(r1.dossier_id) ?? "même dossier" };
    }
    return null;
  };
  const prev = new Map<string, { from: string; e: Edge }>();
  const seen = new Set([a.slug]);
  const queue = [a];
  while (queue.length && !seen.has(b.slug)) {
    const x = queue.shift()!;
    for (const y of actors) {
      if (seen.has(y.slug)) continue;
      const e = edge(x, y);
      if (!e) continue;
      seen.add(y.slug);
      prev.set(y.slug, { from: x.slug, e });
      queue.push(y);
    }
  }
  const steps: { from: string; to: string; e: Edge }[] = [];
  for (let cur = b.slug; prev.has(cur); cur = prev.get(cur)!.from) steps.unshift({ from: prev.get(cur)!.from, to: cur, e: prev.get(cur)!.e });
  const nameOf = (s: string) => actors.find((x) => x.slug === s)?.name ?? s;
  const pick = (which: "a" | "b") => (
    <nav aria-label={which === "a" ? "Premier acteur" : "Second acteur"} className="flex flex-wrap items-center gap-1.5">
      <span className="w-6 text-sm text-subtle">{which === "a" ? "De" : "À"}</span>
      {actors.map((x) => {
        const on = (which === "a" ? a : b).slug === x.slug;
        const other = which === "a" ? b.slug : a.slug;
        if (x.slug === other) return null;
        return (
          <Link key={x.slug} href={viewHref(base, "chemin", which === "a" ? { a: x.slug, b: b.slug } : { a: a.slug, b: x.slug })} aria-current={on ? "true" : undefined} className={chip(on)}>
            {x.name}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Comment passer d&apos;un acteur à l&apos;autre {scope} : chaque étape est une news qui les nomme tous les deux, ou deux news d&apos;un même dossier.</p>
      <div className="flex flex-col gap-2">
        {pick("a")}
        {pick("b")}
      </div>
      {steps.length && steps[steps.length - 1].to === b.slug ? (
        <ol className="m-0 flex list-none flex-col gap-0 p-0">
          <li className="font-serif text-xl font-semibold text-fg">{a.name}</li>
          {steps.map((s) => (
            <li key={s.to} className="flex flex-col gap-1 border-l-2 border-accent/40 py-2 pl-4">
              {s.e.via === "news" ? (
                <Link href={loupe(base, s.e.r.id)} className="text-sm text-body hover:text-fg">
                  <span className="text-xs text-subtle">dans la même news · </span>
                  {title(s.e.r)}
                </Link>
              ) : (
                <span className="flex flex-col gap-1 text-sm">
                  <span className="text-xs text-subtle">dans le même dossier · {short(s.e.name, 60)}</span>
                  <Link href={loupe(base, s.e.r1.id)} className="text-body hover:text-fg">
                    {title(s.e.r1)}
                  </Link>
                  <Link href={loupe(base, s.e.r2.id)} className="text-body hover:text-fg">
                    {title(s.e.r2)}
                  </Link>
                </span>
              )}
              <span className="pt-1 font-serif text-xl font-semibold text-fg">{nameOf(s.to)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <Empty>
          Aucun chemin entre {a.name} et {b.name} {scope} : aucune news ni aucun dossier ne les relie, même par un autre acteur.
        </Empty>
      )}
      {steps.length > 0 && steps[steps.length - 1].to === b.slug && <p className="m-0 text-sm text-subtle">{plural(steps.length, "étape")} entre les deux.</p>}
    </div>
  );
}

// 4. Dossiers liés : deux dossiers sont liés quand ils nomment les mêmes acteurs
export function DossiersLiesView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .map((d) => ({ ...d, heft: d.items.reduce((s, i) => s + i.heft, 0), actors: new Set(d.items.flatMap((i) => actorsOf(i).map((a) => a.name))) }))
    .filter((d) => d.actors.size);
  const pairs = ds
    .flatMap((x, i) => ds.slice(i + 1).map((y) => ({ x, y, shared: [...x.actors].filter((n) => y.actors.has(n)) })))
    .filter((p) => p.shared.length)
    .sort((p, q) => q.shared.length - p.shared.length || q.x.heft + q.y.heft - (p.x.heft + p.y.heft));
  if (!pairs.length) return <Empty>Aucun dossier {scope} ne partage d&apos;acteur avec un autre.</Empty>;
  const degree = new Map<number, number>();
  for (const p of pairs) for (const d of [p.x, p.y]) degree.set(d.id, (degree.get(d.id) ?? 0) + 1);
  const hubs = ds.filter((d) => degree.get(d.id)).sort((a, b) => degree.get(b.id)! - degree.get(a.id)! || b.heft - a.heft).slice(0, 5);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(pairs.length, "lien")} entre dossiers {scope}. Deux dossiers sont liés quand leurs titres nomment un même acteur ; les plus liés d&apos;abord, puis les plus lourds.
      </p>
      <section className="flex flex-col">
        <TierTitle>Les dossiers carrefours</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {hubs.map((d) => (
            <li key={d.id} className="border-b border-line last:border-b-0">
              <Link href={loupeDossier(base, d.id)} className={rowLink}>
                <span className="flex min-w-0 items-baseline gap-2">
                  <Dot slug={d.category} />
                  <span className="min-w-0">{d.name}</span>
                </span>
                <span className="shrink-0 text-xs text-subtle">lié à {plural(degree.get(d.id)!, "dossier")}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col">
        <TierTitle note={pairs.length > 20 ? "20 affichés" : undefined}>Les liens les plus forts</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {pairs.slice(0, 20).map((p) => (
            <li key={`${p.x.id}-${p.y.id}`} className="flex flex-col gap-1.5 border-b border-line py-3 last:border-b-0">
              <span className="grid gap-1 md:grid-cols-[1fr_auto_1fr] md:items-baseline md:gap-3">
                <Link href={loupeDossier(base, p.x.id)} className="text-sm text-body hover:text-fg">
                  {p.x.name}
                </Link>
                <span className="text-xs text-subtle" aria-hidden="true">
                  et
                </span>
                <Link href={loupeDossier(base, p.y.id)} className="text-sm text-body hover:text-fg">
                  {p.y.name}
                </Link>
              </span>
              <span className="flex flex-wrap gap-1.5">
                {p.shared.map((n) => (
                  <span key={n} className={tag}>
                    {n}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// 5. Dossiers passerelles : les affaires qui relient deux de tes sujets suivis, ou deux thèmes
export async function PasserellesView({ supabase, rows, dossiers, cats, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers);
  const ids = ds.flatMap((d) => d.items.map((i) => i.id));
  const { data: topics, error } = await supabase.from("topics").select("id, name").order("name");
  const topicName = new Map(((topics ?? []) as { id: number; name: string }[]).map((tp) => [tp.id, tp.name]));
  const topicsOf = new Map<number, Set<number>>();
  let readError = Boolean(error);
  if (!error && topicName.size >= 2) {
    for (const part of chunks(ids)) {
      const { data, error: e } = await supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part);
      if (e) {
        readError = true;
        break;
      }
      for (const row of (data ?? []) as { cluster_id: number; topic_id: number }[]) {
        const g = topicsOf.get(row.cluster_id);
        if (g) g.add(row.topic_id);
        else topicsOf.set(row.cluster_id, new Set([row.topic_id]));
      }
    }
  }
  const byTopics = ds
    .map((d) => ({ ...d, topics: [...new Set(d.items.flatMap((i) => [...(topicsOf.get(i.id) ?? [])]))].filter((id) => topicName.has(id)) }))
    .filter((d) => d.topics.length >= 2)
    .sort((a, b) => b.topics.length - a.topics.length || b.items.length - a.items.length);
  const byThemes = ds
    .map((d) => ({ ...d, themes: [...new Set(d.items.map((i) => i.category).filter((c): c is string => !!c))] }))
    .filter((d) => d.themes.length >= 2)
    .sort((a, b) => b.themes.length - a.themes.length || b.items.length - a.items.length);
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">Les dossiers {scope} dont les news touchent plusieurs de tes sujets suivis, puis ceux qui passent d&apos;un thème à l&apos;autre.</p>
      <section className="flex flex-col">
        <TierTitle note={byTopics.length ? plural(byTopics.length, "dossier") : undefined}>Entre tes sujets suivis</TierTitle>
        {readError ? (
          <p className="m-0 py-3 text-sm text-muted">Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</p>
        ) : topicName.size < 2 ? (
          <p className="m-0 py-3 text-sm text-muted">
            Il faut au moins deux sujets suivis.{" "}
            <Link href="/reglages" className="text-accent underline decoration-accent/40 underline-offset-4">
              Crée-les dans Réglages
            </Link>
            .
          </p>
        ) : byTopics.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {byTopics.slice(0, 15).map((d) => (
              <li key={d.id} className="flex flex-col gap-1.5 border-b border-line py-3 last:border-b-0">
                <Link href={loupeDossier(base, d.id)} className="text-body hover:text-fg">
                  {d.name}
                </Link>
                <span className="flex flex-wrap gap-1.5">
                  {d.topics.map((id) => (
                    <span key={id} className={tag}>
                      {topicName.get(id)}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-3 text-sm text-muted">Aucun dossier {scope} ne relie deux de tes sujets.</p>
        )}
      </section>
      <section className="flex flex-col">
        <TierTitle note={byThemes.length ? plural(byThemes.length, "dossier") : undefined}>Entre thèmes</TierTitle>
        {byThemes.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {byThemes.slice(0, 15).map((d) => (
              <li key={d.id} className="flex flex-col gap-1.5 border-b border-line py-3 last:border-b-0">
                <Link href={loupeDossier(base, d.id)} className="text-body hover:text-fg">
                  {d.name}
                </Link>
                <span className="flex flex-wrap gap-1.5">
                  {d.themes.map((c) => (
                    <span key={c} className={tag}>
                      <Dot slug={c} />
                      {themeName(cats, c)}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-3 text-sm text-muted">Aucun dossier {scope} ne passe d&apos;un thème à l&apos;autre.</p>
        )}
      </section>
    </div>
  );
}

// 6. Table des appartenances : les news qui réunissent exactement le même thème et les mêmes acteurs
export function AppartenancesView({ rows, cats, scope, base }: ViewProps) {
  const groups = new Map<string, { theme: string | null; actors: string[]; news: ViewRow[] }>();
  for (const r of rows) {
    const actors = actorsOf(r).map((a) => a.name);
    if (!actors.length) continue;
    const key = `${r.category ?? "-"}|${actors.join("+")}`;
    const g = groups.get(key);
    if (g) g.news.push(r);
    else groups.set(key, { theme: r.category, actors, news: [r] });
  }
  const list = [...groups.values()].filter((g) => g.news.length >= 2).sort((a, b) => b.actors.length - a.actors.length || b.news.length - a.news.length);
  if (!list.length) return <Empty>Aucun groupe de news {scope} ne partage exactement le même thème et les mêmes acteurs.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "groupe")} {scope}. Chaque groupe réunit les news qui ont exactement le même thème et nomment exactement les mêmes acteurs ; les combinaisons à plusieurs acteurs d&apos;abord.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {list.slice(0, 12).map((g) => (
          <section key={`${g.theme}|${g.actors.join("+")}`} className="flex flex-col rounded-xl border border-line p-4">
            <span className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className={tag}>
                <Dot slug={g.theme} />
                {themeName(cats, g.theme)}
              </span>
              {g.actors.map((n) => (
                <span key={n} className={`${tag} text-fg`}>
                  {n}
                </span>
              ))}
              <span className="ml-auto text-xs text-subtle">{plural(g.news.length, "news")}</span>
            </span>
            <ul className="m-0 flex list-none flex-col p-0">
              {g.news
                .sort(byImportance)
                .slice(0, 5)
                .map((r) => (
                  <NewsLine key={r.id} r={r} base={base} />
                ))}
            </ul>
            {g.news.length > 5 && <p className="m-0 pt-2 text-xs text-subtle">et {plural(g.news.length - 5, "autre")}</p>}
          </section>
        ))}
      </div>
      {list.length > 12 && <p className="m-0 text-sm text-subtle">12 groupes affichés sur {list.length}.</p>}
    </div>
  );
}

// 7. Carte des voisinages : des news qui se ressemblent alors qu'elles sont dans des dossiers différents
export function VoisinagesView({ rows, scope, base }: ViewProps) {
  const { words, index } = wordIndex(rows);
  // Seuls les mots peu courants rapprochent : un mot présent partout ne dit rien
  const rare = [...index.entries()].filter(([, rs]) => rs.length >= 2 && rs.length <= 12);
  const shared = new Map<string, { a: ViewRow; b: ViewRow; words: string[] }>();
  for (const [w, rs] of rare)
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const [a, b] = rs[i].id < rs[j].id ? [rs[i], rs[j]] : [rs[j], rs[i]];
        if (a.dossier_id != null && a.dossier_id === b.dossier_id) continue;
        const key = `${a.id}-${b.id}`;
        const p = shared.get(key);
        if (p) p.words.push(w);
        else shared.set(key, { a, b, words: [w] });
      }
  const pairs = [...shared.values()]
    .filter((p) => p.words.length >= 2)
    .map((p) => ({ ...p, score: p.words.length / Math.min(words.get(p.a.id)!.size, words.get(p.b.id)!.size) }))
    .sort((p, q) => q.words.length - p.words.length || q.score - p.score || byImportance(p.a, q.a));
  if (!pairs.length) return <Empty>Aucune paire de news {scope} ne se ressemble assez sans être dans le même dossier.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Des news {scope} rangées dans des dossiers différents (ou sans dossier) dont les titres partagent au moins deux mots peu courants. Peut-être une même affaire coupée en deux, ou deux affaires voisines.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {pairs.slice(0, 15).map((p) => (
          <li key={`${p.a.id}-${p.b.id}`} className="flex flex-col gap-1.5 border-b border-line py-3 last:border-b-0">
            {[p.a, p.b].map((r) => (
              <Link key={r.id} href={loupe(base, r.id)} className="flex items-baseline gap-2 text-sm text-body hover:text-fg">
                <Dot slug={r.category} />
                <span className="min-w-0">{title(r)}</span>
                <span className="ml-auto shrink-0 text-xs text-subtle">{r.dossier_id != null ? "dossier" : "seule"}</span>
              </Link>
            ))}
            <span className="flex flex-wrap gap-1.5">
              <span className="sr-only">Mots en commun :</span>
              {p.words.map((w) => (
                <Link key={w} href={viewHref(base, "toile", { mot: w })} className={`${tag} hover:text-fg`}>
                  {w}
                </Link>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {pairs.length > 15 && <p className="m-0 text-sm text-subtle">15 paires affichées sur {pairs.length}.</p>}
    </div>
  );
}

// 8. Toile d'un mot : tout ce qui tourne autour d'un mot peu courant
export function ToileView({ rows, dossiers, scope, params, base }: ViewProps) {
  const { words, index } = wordIndex(rows);
  const candidates = [...index.entries()]
    .filter(([, rs]) => rs.length >= 3 && rs.length <= 20)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr"))
    .slice(0, 30)
    .map(([w]) => w);
  const asked = params.mot && index.has(params.mot) && index.get(params.mot)!.length >= 2 ? params.mot : undefined;
  const mot = asked ?? candidates[0];
  if (!mot) return <Empty>Aucun mot peu courant ne revient dans plusieurs news {scope}.</Empty>;
  const news = [...index.get(mot)!].sort(byImportance);
  const co = new Map<string, number>();
  for (const r of news) for (const w of words.get(r.id)!) if (w !== mot) co.set(w, (co.get(w) ?? 0) + 1);
  const neighbors = [...co.entries()]
    .filter(([, n]) => n >= 2 || news.length < 4)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))
    .slice(0, 8);
  const actors = WIDE_ACTORS.map((a) => ({ name: a.name, n: news.filter((r) => a.test(r.title_fr ?? "")).length })).filter((a) => a.n).sort((a, b) => b.n - a.n);
  const ds = [...new Set(news.map((r) => r.dossier_id).filter((d): d is number => d != null))];
  const R = 92;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Choisis un mot qui revient dans quelques titres {scope} : la toile montre les mots qui l&apos;accompagnent, les acteurs, les dossiers et les news.</p>
      <nav aria-label="Mot" className="flex flex-wrap gap-1.5">
        {(asked && !candidates.includes(asked) ? [asked, ...candidates] : candidates).map((w) => (
          <Link key={w} href={viewHref(base, "toile", { mot: w })} aria-current={w === mot ? "true" : undefined} className={chip(w === mot)}>
            {w}
          </Link>
        ))}
      </nav>
      {neighbors.length > 0 && (
        <div className={frame}>
          <svg viewBox="0 0 360 240" className="mx-auto block h-auto w-full max-w-[560px]" role="img" aria-label={`Mots qui accompagnent « ${mot} » : ${neighbors.map(([w]) => w).join(", ")}`}>
            {neighbors.map(([w, n], i) => {
              const ang = (i / neighbors.length) * Math.PI * 2 - Math.PI / 2;
              const x = 180 + Math.cos(ang) * R * 1.45;
              const y = 120 + Math.sin(ang) * R;
              return (
                <g key={w}>
                  <line x1="180" y1="120" x2={x} y2={y} stroke="#f0bc70" strokeOpacity={0.25 + Math.min(n, 5) * 0.1} strokeWidth={Math.min(n, 4)} />
                  <text x={x} y={y + 4} textAnchor="middle" className="fill-body text-[11px]">
                    {w}
                  </text>
                </g>
              );
            })}
            <circle cx="180" cy="120" r="30" className="fill-[#101216] stroke-accent" />
            <text x="180" y="124" textAnchor="middle" className="fill-accent font-serif text-[13px] font-semibold">
              {short(mot, 14)}
            </text>
          </svg>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-[1fr_2fr]">
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-2">
            <TierTitle>Acteurs</TierTitle>
            {actors.length ? (
              <span className="flex flex-wrap gap-1.5">
                {actors.map((a) => (
                  <span key={a.name} className={tag}>
                    {a.name} · {a.n}
                  </span>
                ))}
              </span>
            ) : (
              <p className="m-0 text-sm text-subtle">Aucun acteur reconnu.</p>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <TierTitle>Dossiers</TierTitle>
            {ds.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {ds.map((id) => (
                  <li key={id}>
                    <Link href={loupeDossier(base, id)} className="block py-1 text-sm text-body hover:text-fg">
                      {dossiers.get(id) ?? "Dossier sans nom"}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-subtle">Aucune de ces news n&apos;est dans un dossier.</p>
            )}
          </section>
        </div>
        <section className="flex flex-col">
          <TierTitle note={plural(news.length, "news")}>News avec « {mot} »</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {news.slice(0, 20).map((r) => (
              <NewsLine key={r.id} r={r} base={base} />
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

// 9. Skyline des acteurs : un immeuble par acteur, aussi haut que ses news ; les fenêtres allumées sont les majeures
export function SkylineView({ rows, scope, base }: ViewProps) {
  const actors = presentActors(rows);
  if (!actors.length) return <Empty>Aucun acteur reconnu {scope}.</Empty>;
  const max = Math.max(...actors.map((a) => a.hits.length));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Un immeuble par acteur cité {scope}, du plus haut au plus bas : sa hauteur suit son nombre de news. Une fenêtre par news : allumée en ambre pour une majeure, plus pâle pour une notable.</p>
      <div className={`relative w-full overflow-x-auto ${frame}`}>
        <ul className="m-0 flex list-none items-end gap-3 px-4 pb-3 pt-6" style={{ minWidth: actors.length * 64 + 32 }}>
          {actors.map((a) => {
            const shown = a.hits.slice(0, 48);
            const maj = a.hits.filter((r) => r.m === "majeure").length;
            const not = a.hits.filter((r) => r.m === "notable").length;
            return (
              <li key={a.slug} className="flex w-[52px] shrink-0 flex-col items-center gap-2">
                <Link href={viewHref(base, "memoire-acteur", { a: a.slug })} className="group flex w-full flex-col items-center gap-1" aria-label={`${a.name} : ${plural(a.hits.length, "news")}, dont ${plural(maj, "majeure")} et ${plural(not, "notable")}`}>
                  <span className="text-xs tabular-nums text-subtle" aria-hidden="true">
                    {a.hits.length}
                  </span>
                  <span
                    className="flex w-full flex-wrap-reverse content-start gap-[3px] rounded-t-md border border-b-0 border-line-strong bg-[#1a1e26] p-1.5 group-hover:border-accent/60"
                    style={{ height: 28 + (a.hits.length / max) * 180 }}
                    aria-hidden="true"
                  >
                    {shown.map((r) => (
                      <span key={r.id} className={`size-[6px] rounded-[1px] ${r.m === "majeure" ? "bg-accent" : r.m === "notable" ? "bg-accent/40" : "bg-line-strong"}`} />
                    ))}
                  </span>
                </Link>
                <span className="w-full truncate text-center text-[11px] text-muted" title={a.name} aria-hidden="true">
                  {a.name}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="m-0 text-xs text-subtle">Toucher un immeuble ouvre la mémoire de l&apos;acteur. Au-delà de 48 news, les fenêtres ne sont plus toutes dessinées.</p>
    </div>
  );
}

// 10. Tableau périodique des acteurs : une case par acteur, avec son symbole, ses news et son thème dominant
export function PeriodiqueView({ rows, cats, scope, base }: ViewProps) {
  const cells = WIDE_ACTORS.map((a) => {
    const hits = rows.filter((r) => a.test(r.title_fr ?? "")).sort(byImportance);
    const by = new Map<string, number>();
    for (const r of hits) if (r.category) by.set(r.category, (by.get(r.category) ?? 0) + 1);
    const theme = [...by.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
    return { ...a, hits, theme, maj: hits.filter((r) => r.m === "majeure").length };
  });
  const present = cells.filter((c) => c.hits.length).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {present} acteurs sur {WIDE_ACTORS.length} apparaissent {scope}. La couleur est celle de leur thème dominant, le chiffre compte leurs news ; les cases éteintes n&apos;ont rien {scope}.
      </p>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4 md:grid-cols-6">
        {cells.map((c) => {
          const body = (
            <>
              <span className="flex items-start justify-between text-xs tabular-nums text-subtle">
                <span>{c.hits.length}</span>
                {c.maj > 0 && <span className="text-accent">{c.maj} maj.</span>}
              </span>
              <span className="font-serif text-3xl font-bold" style={{ color: c.theme ? colorOf(c.theme) : undefined }}>
                {c.sym}
              </span>
              <span className="truncate text-xs text-body">{c.name}</span>
              <span className="truncate text-[11px] text-subtle">{c.hits.length ? themeName(cats, c.theme) : "absent"}</span>
            </>
          );
          return (
            <li key={c.slug}>
              {c.hits.length ? (
                <Link href={viewHref(base, "memoire-acteur", { a: c.slug })} className="flex h-full flex-col gap-0.5 rounded-lg border border-line bg-card p-2.5 hover:border-accent/50" aria-label={`${c.name} : ${plural(c.hits.length, "news")}, dont ${plural(c.maj, "majeure")}, surtout en ${themeName(cats, c.theme)}`}>
                  {body}
                </Link>
              ) : (
                <span className="flex h-full flex-col gap-0.5 rounded-lg border border-dashed border-line p-2.5 opacity-45" aria-label={`${c.name} : aucune news`}>
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 11. Mémoire d'un acteur : toutes ses news de la période, jour par jour
export function MemoireActeurView({ rows, cats, scope, params, base }: ViewProps) {
  const actors = presentActors(rows);
  if (!actors.length) return <Empty>Aucun acteur reconnu {scope}.</Empty>;
  const a = actors.find((x) => x.slug === params.a) ?? actors[0];
  const days = new Map<string, ViewRow[]>();
  for (const r of [...a.hits].sort((x, y) => t(y) - t(x))) {
    const d = dayOf(t(r));
    const g = days.get(d);
    if (g) g.push(r);
    else days.set(d, [r]);
  }
  const maj = a.hits.filter((r) => r.m === "majeure").length;
  const themes = [...new Set(a.hits.map((r) => r.category))];
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Acteur" className="flex flex-wrap gap-1.5">
        {actors.map((x) => (
          <Link key={x.slug} href={viewHref(base, "memoire-acteur", { a: x.slug })} aria-current={x.slug === a.slug ? "true" : undefined} className={chip(x.slug === a.slug)}>
            {x.name} <span className="text-xs tabular-nums opacity-70">{x.hits.length}</span>
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        {a.name} {scope} : {plural(a.hits.length, "news")}, dont {plural(maj, "majeure")}, sur {plural(days.size, "jour")} et {plural(themes.length, "thème")}. Pour ne garder qu&apos;un type de news, choisis un thème plus haut.
      </p>
      <ol className="m-0 flex list-none flex-col gap-5 p-0">
        {[...days.entries()].map(([d, items]) => (
          <li key={d} className="flex flex-col">
            <TierTitle note={plural(items.length, "news")}>{dayLabel(d)}</TierTitle>
            <ul className="m-0 flex list-none flex-col p-0">
              {items.map((r) => (
                <NewsLine
                  key={r.id}
                  r={r}
                  base={base}
                  note={
                    <span className="flex flex-col items-end gap-0.5">
                      <MagnitudeBadge m={r.m} />
                      <span>
                        {at(r.first_at)} · {themeName(cats, r.category)}
                      </span>
                    </span>
                  }
                />
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

// 12. Avant-coureurs : les news discrètes qui précédaient une affaire devenue majeure
export function AvantCoureursView({ rows, dossiers, scope, base }: ViewProps) {
  const list = dossiersOf(rows, dossiers)
    .map((d) => {
      const first = d.items.find((i) => i.m === "majeure");
      if (!first) return null;
      const before = d.items.filter((i) => t(i) < t(first) && i.m !== "majeure");
      return before.length ? { ...d, first, before, lead: t(first) - t(before[0]) } : null;
    })
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .sort((a, b) => b.lead - a.lead);
  if (!list.length) return <Empty>Aucune affaire majeure {scope} n&apos;a été précédée par des news plus discrètes du même dossier.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "affaire")} {scope} ont eu des signes avant-coureurs : des news notables ou mineures du même dossier, parues avant sa première news majeure. Les plus longues avances d&apos;abord.
      </p>
      <ul className="m-0 flex list-none flex-col gap-6 p-0">
        {list.slice(0, 15).map((d) => (
          <li key={d.id} className="flex flex-col">
            <TierTitle note={`${dur(d.lead)} d'avance`}>
              <Link href={loupeDossier(base, d.id)} className="normal-case tracking-normal text-fg hover:text-accent">
                {short(d.name, 70)}
              </Link>
            </TierTitle>
            <ol className="m-0 flex list-none flex-col p-0">
              {d.before.map((r) => (
                <NewsLine key={r.id} r={r} base={base} note={`${dur(t(d.first) - t(r))} avant · ${plural(r.editors, "rédaction")}`} />
              ))}
              <li className="border-b border-line last:border-b-0">
                <Link href={loupe(base, d.first.id)} className={`${rowLink} font-semibold text-fg`}>
                  <span className="min-w-0">{title(d.first)}</span>
                  <span className="shrink-0">
                    <MagnitudeBadge m="majeure" />
                  </span>
                </Link>
              </li>
            </ol>
          </li>
        ))}
      </ul>
      {list.length > 15 && <p className="m-0 text-sm text-subtle">15 affaires affichées sur {list.length}.</p>}
    </div>
  );
}

// 13. Relais entre thèmes : dans un dossier, dans quel thème tombe la news suivante ?
export function RelaisView({ rows, dossiers, cats, scope, base }: ViewProps) {
  const moves = new Map<string, Map<string, { n: number; example: { from: ViewRow; to: ViewRow } }>>();
  const stays = new Map<string, number>();
  for (const d of dossiersOf(rows, dossiers)) {
    for (let i = 1; i < d.items.length; i++) {
      const a = d.items[i - 1];
      const b = d.items[i];
      if (!a.category || !b.category) continue;
      if (a.category === b.category) {
        stays.set(a.category, (stays.get(a.category) ?? 0) + 1);
        continue;
      }
      const m = moves.get(a.category) ?? new Map();
      const cur = m.get(b.category);
      if (cur) cur.n++;
      else m.set(b.category, { n: 1, example: { from: a, to: b } });
      moves.set(a.category, m);
    }
  }
  const from = cats.filter((c) => moves.has(c.slug) || stays.has(c.slug));
  if (!from.length) return <Empty>Pas assez de dossiers à plusieurs news {scope} pour suivre les relais.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Dans chaque dossier {scope}, on regarde la news qui suit chaque news. Après une news d&apos;un thème, la suite reste-t-elle dans le même thème, ou passe-t-elle à un autre ?</p>
      <div className="grid gap-6 md:grid-cols-2">
        {from.map((c) => {
          const out = [...(moves.get(c.slug)?.entries() ?? [])].sort((x, y) => y[1].n - x[1].n);
          const total = out.reduce((s, [, v]) => s + v.n, 0) + (stays.get(c.slug) ?? 0);
          return (
            <section key={c.slug} className="flex flex-col gap-2">
              <TierTitle note={plural(total, "suite")}>
                <span style={{ color: colorOf(c.slug) }}>Après {c.name}</span>
              </TierTitle>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {(stays.get(c.slug) ?? 0) > 0 && (
                  <li className="grid grid-cols-[1fr_auto] items-center gap-3 text-sm">
                    <span className="flex flex-col gap-1">
                      <span className="text-body">Reste en {c.name}</span>
                      <span className="h-1.5 rounded-full bg-line" aria-hidden="true">
                        <span className="block h-full rounded-full bg-line-strong" style={{ width: `${(stays.get(c.slug)! / total) * 100}%` }} />
                      </span>
                    </span>
                    <span className="tabular-nums text-muted">{stays.get(c.slug)}</span>
                  </li>
                )}
                {out.map(([to, v]) => (
                  <li key={to} className="grid grid-cols-[1fr_auto] items-center gap-3 text-sm">
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="flex items-center gap-2 text-body">
                        <Dot slug={to} />
                        Passe en {themeName(cats, to)}
                      </span>
                      <span className="h-1.5 rounded-full bg-line" aria-hidden="true">
                        <span className="block h-full rounded-full" style={{ width: `${(v.n / total) * 100}%`, background: colorOf(to) }} />
                      </span>
                      <Link href={loupe(base, v.example.to.id)} className="truncate text-xs text-subtle hover:text-fg">
                        ex. {title(v.example.to)}
                      </Link>
                    </span>
                    <span className="tabular-nums text-muted">{v.n}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
