/**
 * Vues du groupe C, paquet 2 (2026-11-29) : « passe par dossier ».
 * Elles lisent public.dossier_analysis, remplie à la notation depuis le 29/11 (étape 8 bis, migration 0040) :
 * liens entre épisodes, apport de chaque news, questions ouvertes, promesses, précédents, décisions.
 * Seuls les dossiers qui ont une news sur la période (et le thème) sont lus.
 * Composants serveur ; tout texte venu de l'IA est affiché comme texte, jamais comme HTML.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { IconCheck, IconClock, IconClose, IconIdea, IconKeyDate, IconMilestone, IconWarning } from "@/components/Icons";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

// ───────────── Outils communs ─────────────

const DAY = 86400_000;
const TZ = "Europe/Paris";
const DOSSIERS_MAX = 80;

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-xs text-subtle">{children}</p>;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const plural = (n: number, w: string, pl = `${w}s`) => `${n.toLocaleString("fr-FR")} ${n > 1 ? pl : w}`;
const loupeNews = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const loupeDossier = (base: ViewBase, id: number) => viewHref(base, "loupe", { dossier: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);

/** Espaces insécables du français dans les textes de l'IA : « : », « ? », « ! », « ; », guillemets, milliers */
const fr = (s: string) =>
  s
    .replace(/[\t\n\r ]+/g, " ")
    .trim()
    .replace(/ ([:;?!»])/g, " $1")
    .replace(/« /g, "« ")
    .replace(/(\d) (?=\d{3}\b)/g, "$1 ");

const EMPTY_NOTE = "L'analyse des dossiers se remplit à chaque tri depuis le 29/11 ; reviens dans quelques heures.";

/** Date du jour à Paris, au format AAAA-MM-JJ */
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
/** « 12 nov. » (ou « 12 nov. 2025 » hors de l'année en cours) ; « novembre 2026 » pour une date AAAA-MM */
function fmtDate(d: string): string {
  const year = todayIso().slice(0, 4);
  if (/^\d{4}-\d{2}$/.test(d)) return new Date(`${d}-01T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", month: "long", year: "numeric" });
  const x = new Date(`${d}T12:00:00Z`);
  if (Number.isNaN(x.getTime())) return d;
  return x.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", ...(d.slice(0, 4) === year ? {} : { year: "numeric" }) });
}
/** Jours entiers de a à b (dates AAAA-MM-JJ ; une date AAAA-MM compte pour le 1er du mois) */
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b.length === 7 ? `${b}-01` : b}T12:00:00Z`) - Date.parse(`${a.length === 7 ? `${a}-01` : a}T12:00:00Z`)) / DAY);
const fmtNewsDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "short" });

// ───────────── Lecture de l'analyse ─────────────

type Relation = "reponse" | "suite" | "decision" | "contredit" | "precise";
type LinkA = { from: number; to: number; relation: Relation };
type Promise_ = { what: string; due: string | null; state: "en_attente" | "tenue" | "echue" };
type Decision = { what: string; state: "en_vigueur" | "annulee" | "proposee" };
type Precedent = { what: string; date: string };
type Analysis = { links: LinkA[]; contribution: Map<number, string>; questions: string[]; promises: Promise_[]; precedents: Precedent[]; decisions: Decision[] };
/** Un dossier de la période et son analyse ; best : sa news la plus importante sur la période */
type DA = { id: number; name: string; best: ViewRow; inPeriod: number; analyzedAt: string; a: Analysis };
type NewsLite = { id: number; title: string; first_at: string; category: string | null; inPeriod: boolean };
type Loaded = { list: DA[]; active: number; news: Map<number, NewsLite>; error: boolean };

const RELATIONS: Relation[] = ["reponse", "suite", "decision", "contredit", "precise"];
const str = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(v);

/** Relecture défensive : la base valide déjà le format (migration 0040), on ne garde que ce qui est bien formé */
function parse(raw: unknown): Analysis {
  const p = obj(raw);
  const links: LinkA[] = [];
  for (const e of arr(p.links).map(obj)) {
    const from = int(e.from);
    const to = int(e.to);
    if (from && to && RELATIONS.includes(e.relation as Relation)) links.push({ from, to, relation: e.relation as Relation });
  }
  const contribution = new Map<number, string>();
  for (const e of arr(p.contribution).map(obj)) {
    const id = int(e.id);
    const t = str(e.new);
    if (id && t) contribution.set(id, t);
  }
  const questions = arr(p.open_questions).map((q) => str(q)).filter((q): q is string => !!q).slice(0, 3);
  const promises: Promise_[] = [];
  for (const e of arr(p.promises).map(obj)) {
    const what = str(e.what);
    const state = e.state === "tenue" || e.state === "echue" || e.state === "en_attente" ? e.state : null;
    if (what && state) promises.push({ what, state, due: isDate(e.due) && e.due.length === 10 ? e.due : null });
  }
  const precedents: Precedent[] = [];
  for (const e of arr(p.precedents).map(obj)) {
    const what = str(e.what);
    if (what && isDate(e.date)) precedents.push({ what, date: e.date });
  }
  const decisions: Decision[] = [];
  for (const e of arr(p.decisions).map(obj)) {
    const what = str(e.what);
    const state = e.state === "en_vigueur" || e.state === "annulee" || e.state === "proposee" ? e.state : null;
    if (what && state) decisions.push({ what, state });
  }
  return { links, contribution, questions, promises, precedents, decisions };
}

/**
 * Analyses des dossiers actifs sur la période (les plus importants d'abord, 80 au plus).
 * withNews : charge aussi le titre et la date des news citées par l'analyse, y compris celles d'avant la période.
 */
async function loadAnalyses({ supabase, rows, dossiers }: ViewProps, withNews = false): Promise<Loaded> {
  const best = new Map<number, ViewRow>();
  const count = new Map<number, number>();
  for (const r of rows) {
    if (r.dossier_id == null) continue;
    count.set(r.dossier_id, (count.get(r.dossier_id) ?? 0) + 1);
    const b = best.get(r.dossier_id);
    if (!b || byImportance(r, b) < 0) best.set(r.dossier_id, r);
  }
  const ids = [...best.values()].sort(byImportance).map((r) => r.dossier_id as number).slice(0, DOSSIERS_MAX);
  const out: Loaded = { list: [], active: best.size, news: new Map(), error: false };
  if (!ids.length) return out;
  const order = new Map(ids.map((id, i) => [id, i]));
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("dossier_analysis").select("dossier_id, analysis, analyzed_at").in("dossier_id", part);
    if (error) return { ...out, error: true };
    for (const d of (data ?? []) as { dossier_id: number; analysis: unknown; analyzed_at: string }[]) {
      const b = best.get(d.dossier_id);
      if (!b) continue;
      out.list.push({ id: d.dossier_id, name: dossiers.get(d.dossier_id) ?? b.title_fr ?? "Dossier sans titre", best: b, inPeriod: count.get(d.dossier_id) ?? 0, analyzedAt: d.analyzed_at, a: parse(d.analysis) });
    }
  }
  out.list.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  if (!withNews) return out;
  for (const r of rows) out.news.set(r.id, { id: r.id, title: r.title_fr ?? "Sans titre", first_at: r.first_at, category: r.category, inPeriod: true });
  const wanted = new Set<number>();
  for (const d of out.list) {
    for (const id of d.a.contribution.keys()) wanted.add(id);
    for (const l of d.a.links) wanted.add(l.from).add(l.to);
  }
  const missing = [...wanted].filter((id) => !out.news.has(id));
  for (const part of chunks(missing)) {
    const { data, error } = await supabase.from("clusters").select("id, title_fr, first_at, category").in("id", part);
    if (error) return { ...out, error: true };
    for (const c of (data ?? []) as { id: number; title_fr: string | null; first_at: string; category: string | null }[])
      out.news.set(c.id, { id: c.id, title: c.title_fr ?? "Sans titre", first_at: c.first_at, category: c.category, inPeriod: false });
  }
  return out;
}

/** États communs : erreur, aucun dossier, analyse pas encore faite. Renvoie null quand la vue peut s'afficher. */
function guard(d: Loaded, scope: string): React.ReactNode | null {
  if (d.error) return <Empty>L&apos;analyse des dossiers n&apos;a pas pu être lue. Réessaie dans un instant.</Empty>;
  if (!d.active) return <Empty>Aucun dossier {scope}. Les dossiers se forment à la notation, dès qu&apos;une affaire a au moins deux news.</Empty>;
  if (!d.list.length)
    return (
      <Empty>
        Aucun des {plural(d.active, "dossier")} {scope} n&apos;est encore analysé. {EMPTY_NOTE}
      </Empty>
    );
  return null;
}
/** Rien à montrer pour cette vue, alors que des dossiers sont analysés */
const Nothing = ({ d, children }: { d: Loaded; children: React.ReactNode }) => (
  <Empty>
    {children} dans les {plural(d.list.length, "dossier analysé", "dossiers analysés")}. {d.list.length < 10 ? EMPTY_NOTE : ""}
  </Empty>
);
const Coverage = ({ d, scope }: { d: Loaded; scope: string }) => (
  <Note>
    {plural(d.list.length, "dossier analysé", "dossiers analysés")} sur {plural(d.active, "dossier actif", "dossiers actifs")} {scope}
    {d.active > DOSSIERS_MAX ? ` (les ${DOSSIERS_MAX} plus importants lus)` : ""}. L&apos;analyse est faite par l&apos;IA à la notation et refaite quand le dossier reçoit une news{d.list.length < d.active ? " ; les autres dossiers viendront aux prochains tris" : ""}.
  </Note>
);
const DossierHead = ({ d, base, extra }: { d: DA; base: ViewBase; extra?: React.ReactNode }) => (
  <div className="flex flex-col gap-0.5">
    <Link href={loupeDossier(base, d.id)} className="flex items-baseline gap-2 font-serif text-lg/6 font-semibold text-fg hover:text-accent-fg">
      <Dot slug={d.best.category} />
      {fr(d.name)}
    </Link>
    <span className="pl-4 text-xs text-subtle">
      {plural(d.inPeriod, "news")} sur la période{extra ? <> · {extra}</> : null}
    </span>
  </div>
);
const Card = ({ children }: { children: React.ReactNode }) => <li className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4">{children}</li>;
const Cards = ({ children }: { children: React.ReactNode }) => <ul className="m-0 flex list-none flex-col gap-3 p-0">{children}</ul>;
const Lead = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-sm text-muted">{children}</p>;

/** Une promesse « en attente » dont la date est passée est affichée comme échue */
const effective = (p: Promise_, today: string): Promise_["state"] => (p.state === "en_attente" && p.due && p.due < today ? "echue" : p.state);
type Item<T> = { d: DA; x: T };
const flat = <T,>(list: DA[], pick: (a: Analysis) => T[]): Item<T>[] => list.flatMap((d) => pick(d.a).map((x) => ({ d, x })));

const DossierRef = ({ d, base }: { d: DA; base: ViewBase }) => (
  <Link href={loupeDossier(base, d.id)} className="inline-flex items-baseline gap-1.5 text-xs text-subtle hover:text-fg">
    <Dot slug={d.best.category} />
    {fr(d.name)}
  </Link>
);
const Row = ({ icon, children, aside }: { icon: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) => (
  <li className="flex gap-3 border-b border-line py-3 last:border-b-0">
    <span className="mt-0.5 shrink-0 text-muted" aria-hidden="true">
      {icon}
    </span>
    <span className="flex min-w-0 flex-1 flex-col gap-1">{children}</span>
    {aside && <span className="shrink-0 text-right text-xs text-subtle tabular-nums">{aside}</span>}
  </li>
);

// ───────────── Liens entre épisodes ─────────────

const REL_LABEL: Record<Relation, string> = { reponse: "Réponse", suite: "Suite", decision: "Décision", contredit: "Contredit", precise: "Précision" };
const REL_COLOR: Record<Relation | "depart", string> = {
  depart: "bg-transparent border border-line-strong",
  suite: "bg-slate-400/70",
  precise: "bg-sky-400/70",
  reponse: "bg-amber-400/80",
  decision: "bg-emerald-400/80",
  contredit: "bg-rose-400/80",
};
const RelTag = ({ r }: { r: Relation }) => (
  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line px-2 text-[11px]/5 text-muted">
    <span className={`inline-block size-2 rounded-full ${REL_COLOR[r]}`} aria-hidden="true" />
    {REL_LABEL[r]}
  </span>
);
const NewsTitle = ({ n, base }: { n: NewsLite | undefined; base: ViewBase }) =>
  n ? (
    <Link href={loupeNews(base, n.id)} className="text-body hover:text-fg">
      {fr(n.title)}
    </Link>
  ) : (
    <span className="text-subtle">News retirée</span>
  );

/** Épisodes d'un dossier : ceux de l'analyse, dans l'ordre chronologique */
function episodes(d: DA, news: Map<number, NewsLite>): NewsLite[] {
  const ids = new Set<number>([...d.a.contribution.keys(), ...d.a.links.flatMap((l) => [l.from, l.to])]);
  return [...ids]
    .map((id) => news.get(id))
    .filter((n): n is NewsLite => !!n)
    .sort((a, b) => Date.parse(a.first_at) - Date.parse(b.first_at) || a.id - b.id);
}

type Node = { id: number; rel: Relation | null; kids: Node[] };
/** Arbre des ricochets : chaque news pend sous celle qu'elle suit ; les news sans lien sont des départs */
function tree(d: DA, news: Map<number, NewsLite>): Node[] {
  const eps = episodes(d, news);
  const up = new Map(d.a.links.map((l) => [l.from, l]));
  const nodes = new Map<number, Node>(eps.map((n) => [n.id, { id: n.id, rel: up.get(n.id)?.relation ?? null, kids: [] }]));
  const roots: Node[] = [];
  for (const n of eps) {
    const node = nodes.get(n.id)!;
    const parent = up.has(n.id) ? nodes.get(up.get(n.id)!.to) : undefined;
    if (parent && parent !== node) parent.kids.push(node);
    else roots.push(node);
  }
  return roots;
}
const MAX_INDENT = 4;
function Branch({ nodes, depth, d, news, base }: { nodes: Node[]; depth: number; d: DA; news: Map<number, NewsLite>; base: ViewBase }) {
  return (
    <ul className={`m-0 flex list-none flex-col gap-2 p-0 ${depth > 0 && depth <= MAX_INDENT ? "border-l border-line pl-3 sm:pl-4" : ""}`}>
      {nodes.map((n) => {
        const item = news.get(n.id);
        const apport = d.a.contribution.get(n.id);
        return (
          <li key={n.id} className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2 text-xs text-subtle">
                {n.rel ? <RelTag r={n.rel} /> : <span className="rounded-full border border-dashed border-line-strong px-2 text-[11px]/5">Départ</span>}
                {item && <span className="tabular-nums">{fmtNewsDay(item.first_at)}</span>}
              </span>
              <span className="text-sm">
                <NewsTitle n={item} base={base} />
              </span>
              {apport && <span className="text-xs text-muted">{fr(apport)}</span>}
            </div>
            {n.kids.length > 0 && <Branch nodes={n.kids} depth={depth + 1} d={d} news={news} base={base} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Ricochets : qu'est-ce qui a déclenché quoi, dossier par dossier */
export async function RicochetsView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const strong = (x: DA) => x.a.links.filter((l) => l.relation !== "suite" && l.relation !== "precise").length;
  const list = d.list.filter((x) => x.a.links.length > 0).sort((a, b) => Number(strong(b) > 0) - Number(strong(a) > 0) || byImportance(a.best, b.best)).slice(0, 15);
  if (!list.length) return <Nothing d={d}>Aucun lien entre épisodes</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>
        Chaque news pend sous celle qui l&apos;a provoquée. Les affaires où une news répond à une autre, la contredit ou tranche en premier, puis les simples suites.
      </Lead>
      <Cards>
        {list.map((x) => (
          <Card key={x.id}>
            <DossierHead d={x} base={p.base} extra={plural(x.a.links.length, "lien")} />
            <Branch nodes={tree(x, d.news)} depth={0} d={x} news={d.news} base={p.base} />
          </Card>
        ))}
      </Cards>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Suites expérimentales : la nature des suites de chaque affaire, en bande de couleurs */
export async function SuitesView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const list = d.list.filter((x) => x.a.links.length > 0).slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune suite reliée</Nothing>;
  const total = new Map<Relation, number>(RELATIONS.map((r) => [r, 0]));
  for (const x of list) for (const l of x.a.links) total.set(l.relation, (total.get(l.relation) ?? 0) + 1);
  const sum = [...total.values()].reduce((a, b) => a + b, 0);
  const order: Relation[] = ["suite", "precise", "reponse", "decision", "contredit"];
  return (
    <div className="flex flex-col gap-6">
      <Lead>
        Vue d&apos;essai. Chaque case est une news de l&apos;affaire, dans l&apos;ordre de parution, colorée selon ce qu&apos;elle fait de la précédente. Une affaire toute grise avance par petites suites, une affaire colorée bouge vraiment.
      </Lead>
      <section aria-labelledby="suites-total" className="flex flex-col gap-2">
        <h2 id="suites-total" className="m-0 font-sans text-sm font-semibold">
          Sur l&apos;ensemble, {plural(sum, "lien")}
        </h2>
        <div className="flex h-3 overflow-hidden rounded-full bg-line/40" aria-hidden="true">
          {order.map((r) => (total.get(r) ? <span key={r} className={REL_COLOR[r]} style={{ width: `${(100 * (total.get(r) ?? 0)) / sum}%` }} /> : null))}
        </div>
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted">
          {order.map((r) => (
            <li key={r} className="flex items-center gap-1.5">
              <span className={`inline-block size-2.5 rounded-sm ${REL_COLOR[r]}`} aria-hidden="true" />
              {REL_LABEL[r]} <span className="tabular-nums text-subtle">{total.get(r)}</span>
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className={`inline-block size-2.5 rounded-sm ${REL_COLOR.depart}`} aria-hidden="true" />
            Départ, sans lien
          </li>
        </ul>
      </section>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {list.map((x) => {
          const up = new Map(x.a.links.map((l) => [l.from, l]));
          const eps = episodes(x, d.news);
          return (
            <li key={x.id} className="flex flex-col gap-2">
              <DossierHead d={x} base={p.base} />
              <ol className="m-0 flex list-none flex-wrap gap-1 p-0 pl-4">
                {eps.map((n) => {
                  const l = up.get(n.id);
                  const what = l ? `${REL_LABEL[l.relation]} : ${fr(n.title)}` : `Départ : ${fr(n.title)}`;
                  return (
                    <li key={n.id}>
                      <Link href={loupeNews(p.base, n.id)} title={what} className={`block h-6 w-8 rounded ${REL_COLOR[l?.relation ?? "depart"]} ${n.inPeriod ? "" : "opacity-60"} hover:ring-2 hover:ring-accent/60`}>
                        <span className="sr-only">
                          {fmtNewsDay(n.first_at)}, {what}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </li>
          );
        })}
      </ul>
      <Note>Cases pâles : news d&apos;avant la période. La nature de chaque lien est lue par l&apos;IA sur les 12 dernières news du dossier.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** À la barre : les news qui en contredisent une autre, face à face, avec les rédactions qui les portent */
export async function BarreView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const pairs = flat(d.list, (a) => a.links.filter((l) => l.relation === "contredit")).slice(0, 20);
  if (!pairs.length) return <Nothing d={d}>Aucune news qui en contredit une autre</Nothing>;
  // Rédactions de chaque news en cause : le média d'origine (Google News) ou le nom de la source
  const ids = [...new Set(pairs.flatMap(({ x }) => [x.from, x.to]))];
  const who = new Map<number, string[]>();
  for (const part of chunks(ids)) {
    const { data } = await p.supabase.from("articles").select("cluster_id, origin_name, mentions(sources(name, kind))").in("cluster_id", part).limit(600);
    type A = { cluster_id: number; origin_name: string | null; mentions: { sources: { name: string; kind: string } | { name: string; kind: string }[] | null }[] | null };
    for (const a of (data ?? []) as A[]) {
      const s = (a.mentions ?? []).flatMap((m) => (Array.isArray(m.sources) ? m.sources : m.sources ? [m.sources] : []));
      const name = a.origin_name ?? s.find((x) => x.kind === "rss")?.name ?? s[0]?.name;
      if (!name) continue;
      const l = who.get(a.cluster_id) ?? [];
      if (!l.includes(name)) l.push(name);
      who.set(a.cluster_id, l);
    }
  }
  const Side = ({ id, label, d: x }: { id: number; label: string; d: DA }) => {
    const n = d.news.get(id);
    const names = who.get(id) ?? [];
    return (
      <div className="flex flex-1 flex-col gap-1.5 rounded-lg border border-line p-3">
        <span className="text-xs text-subtle">
          {label}
          {n ? ` · ${fmtNewsDay(n.first_at)}` : ""}
        </span>
        <span className="text-sm font-semibold text-fg">{fr(x.a.contribution.get(id) ?? n?.title ?? "News retirée")}</span>
        <span className="text-xs">
          <NewsTitle n={n} base={p.base} />
        </span>
        {names.length > 0 && (
          <span className="text-xs text-muted">
            Porté par {names.slice(0, 3).join(", ")}
            {names.length > 3 ? ` et ${plural(names.length - 3, "autre")}` : ""}
          </span>
        )}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-5">
      <Lead>
        Les news qu&apos;une suite vient contredire, face à face. En gras, ce que chacune affirme de neuf selon l&apos;IA&nbsp;: c&apos;est sur ce point que porte le désaccord. En dessous, les rédactions qui le portent.
      </Lead>
      <Cards>
        {pairs.map(({ d: x, x: l }) => (
          <Card key={`${x.id}-${l.from}`}>
            <DossierHead d={x} base={p.base} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Side id={l.to} label="D'abord" d={x} />
              <span className="flex items-center justify-center text-xs text-rose-300" aria-hidden="true">
                contredit par
              </span>
              <Side id={l.from} label="Puis" d={x} />
            </div>
          </Card>
        ))}
      </Cards>
      <Note>Les auteurs exacts de chaque affirmation ne sont pas relevés : la vue montre les rédactions qui ont publié chaque news.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Apport propre : ce que chaque news ajoute à son affaire */
export async function ApportView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const asked = p.params.dossier ? Number(p.params.dossier) : null;
  const list = d.list.filter((x) => x.a.contribution.size > 0 && (asked == null || x.id === asked)).slice(0, 12);
  if (!list.length) return asked != null ? <Empty>Ce dossier n&apos;est pas encore analysé {p.scope}. {EMPTY_NOTE}</Empty> : <Nothing d={d}>Aucun apport relevé</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Pour chaque affaire, ce que chaque news apporte de neuf, en douze mots au plus, dans l&apos;ordre de parution. De quoi voir si la dernière news vaut la lecture.</Lead>
      <Cards>
        {list.map((x) => (
          <Card key={x.id}>
            <DossierHead d={x} base={p.base} />
            <ol className="m-0 flex list-none flex-col p-0">
              {episodes(x, d.news)
                .filter((n) => x.a.contribution.has(n.id))
                .map((n) => (
                  <li key={n.id} className="grid grid-cols-[4.5rem_1fr] gap-x-3 border-b border-line py-2 last:border-b-0">
                    <span className={`pt-0.5 text-xs tabular-nums ${n.inPeriod ? "text-accent-fg" : "text-subtle"}`}>{fmtNewsDay(n.first_at)}</span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm text-fg">{fr(x.a.contribution.get(n.id)!)}</span>
                      <span className="text-xs">
                        <NewsTitle n={n} base={p.base} />
                      </span>
                    </span>
                  </li>
                ))}
            </ol>
          </Card>
        ))}
      </Cards>
      <Note>Dates en couleur : news de la période. L&apos;IA lit les 12 dernières news de chaque dossier.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── Questions et précédents ─────────────

/** Questions ouvertes : ce qui reste en suspens dans chaque affaire */
export async function QuestionsView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const list = d.list.filter((x) => x.a.questions.length > 0).slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune question ouverte</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Ce que les news ne disent pas encore, affaire par affaire, de la plus importante à la moins importante. Les réponses viendront peut-être avec les prochaines news.</Lead>
      <Cards>
        {list.map((x) => (
          <Card key={x.id}>
            <DossierHead d={x} base={p.base} />
            <ul className="m-0 flex list-none flex-col gap-2 p-0 pl-4">
              {x.a.questions.map((q, i) => (
                <li key={i} className="flex gap-2 text-sm text-body">
                  <span className="mt-0.5 shrink-0 text-muted" aria-hidden="true">
                    <IconIdea size={14} />
                  </span>
                  {fr(q)}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </Cards>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Précédents datés : les faits antérieurs qui éclairent les affaires du moment, sur une frise */
export async function PrecedentsView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const items = flat(d.list, (a) => a.precedents).sort((a, b) => a.x.date.localeCompare(b.x.date));
  if (!items.length) return <Nothing d={d}>Aucun précédent daté</Nothing>;
  const today = todayIso();
  const years = new Map<string, typeof items>();
  for (const it of items) {
    const y = it.x.date.slice(0, 4);
    years.set(y, [...(years.get(y) ?? []), it]);
  }
  return (
    <div className="flex flex-col gap-5">
      <Lead>Les faits plus anciens que l&apos;IA rappelle pour comprendre chaque affaire, du plus ancien au plus récent. Deux au plus par dossier.</Lead>
      {[...years.entries()].map(([y, list]) => (
        <section key={y} aria-labelledby={`prec-${y}`} className="flex flex-col gap-1">
          <h2 id={`prec-${y}`} className="m-0 font-sans text-sm font-semibold text-muted">
            {y}
          </h2>
          <ol className="m-0 flex list-none flex-col p-0">
            {list.map(({ d: x, x: pr }, i) => {
              const ago = daysFrom(pr.date, today);
              return (
                <Row key={`${x.id}-${i}`} icon={<IconMilestone />} aside={ago > 0 ? `il y a ${plural(ago, "jour")}` : "aujourd'hui"}>
                  <span className="text-xs text-accent-fg tabular-nums">{fmtDate(pr.date)}</span>
                  <span className="text-sm text-fg">{fr(pr.what)}</span>
                  <DossierRef d={x} base={p.base} />
                </Row>
              );
            })}
          </ol>
        </section>
      ))}
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── Promesses ─────────────

const dueLabel = (due: string | null, today: string) => {
  if (!due) return "sans date";
  const n = daysFrom(today, due);
  return n === 0 ? "aujourd'hui" : n > 0 ? `dans ${plural(n, "jour")}` : `${plural(-n, "jour")} de retard`;
};

/** Promesses échues : annoncées pour une date passée, ou déclarées échues par l'analyse */
export async function PromessesEchuesView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const today = todayIso();
  const all = flat(d.list, (a) => a.promises);
  const late = all.filter((i) => effective(i.x, today) === "echue").sort((a, b) => (a.x.due ?? "9").localeCompare(b.x.due ?? "9"));
  const soon = all.filter((i) => effective(i.x, today) === "en_attente" && i.x.due && daysFrom(today, i.x.due) <= 7).sort((a, b) => a.x.due!.localeCompare(b.x.due!));
  if (!late.length && !soon.length) return <Nothing d={d}>Aucune promesse échue ni due dans la semaine</Nothing>;
  return (
    <div className="flex flex-col gap-6">
      <Lead>Ce qui avait été annoncé pour une date déjà passée sans que les news ne disent que c&apos;est fait. Une promesse encore « en attente » dont la date est dépassée compte ici comme échue.</Lead>
      <section aria-labelledby="echues" className="flex flex-col gap-1">
        <h2 id="echues" className="m-0 font-sans text-lg/7 font-semibold">
          Échues <span className="text-subtle">{late.length}</span>
        </h2>
        {late.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {late.map(({ d: x, x: pr }, i) => (
              <Row key={`${x.id}-${i}`} icon={<IconWarning />} aside={pr.due ? dueLabel(pr.due, today) : "date non dite"}>
                <span className="text-sm text-fg">{fr(pr.what)}</span>
                <span className="text-xs text-muted">{pr.due ? `Attendue le ${fmtDate(pr.due)}${pr.state === "en_attente" ? ", toujours pas signalée comme tenue" : ""}` : "Déclarée échue par l'analyse"}</span>
                <DossierRef d={x} base={p.base} />
              </Row>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-3 text-sm text-muted">Aucune promesse échue dans les dossiers analysés.</p>
        )}
      </section>
      {soon.length > 0 && (
        <section aria-labelledby="bientot" className="flex flex-col gap-1">
          <h2 id="bientot" className="m-0 font-sans text-lg/7 font-semibold">
            Dues dans la semaine <span className="text-subtle">{soon.length}</span>
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {soon.map(({ d: x, x: pr }, i) => (
              <Row key={`${x.id}-${i}`} icon={<IconClock />} aside={dueLabel(pr.due, today)}>
                <span className="text-sm text-fg">{fr(pr.what)}</span>
                <span className="text-xs text-muted">Attendue le {fmtDate(pr.due!)}</span>
                <DossierRef d={x} base={p.base} />
              </Row>
            ))}
          </ul>
        </section>
      )}
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Bilan des promesses : tenues, en attente, échues (bande proportionnelle) */
function Ledger({ items, today }: { items: Item<Promise_>[]; today: string }) {
  const n = { tenue: 0, en_attente: 0, echue: 0 };
  for (const i of items) n[effective(i.x, today)]++;
  const sum = items.length;
  const parts = [
    ["tenue", "tenues", "bg-emerald-400/80"],
    ["en_attente", "en attente", "bg-slate-400/60"],
    ["echue", "échues", "bg-rose-400/80"],
  ] as const;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-3 overflow-hidden rounded-full bg-line/40" aria-hidden="true">
        {parts.map(([k, , c]) => (n[k] ? <span key={k} className={c} style={{ width: `${(100 * n[k]) / sum}%` }} /> : null))}
      </div>
      <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {parts.map(([k, label, c]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={`inline-block size-2.5 rounded-sm ${c}`} aria-hidden="true" />
            <span className="tabular-nums">{n[k]}</span> {label}
          </span>
        ))}
      </p>
    </div>
  );
}

/** Conditions remplies : les promesses que les news disent tenues */
export async function ConditionsView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const today = todayIso();
  const all = flat(d.list, (a) => a.promises);
  if (!all.length) return <Nothing d={d}>Aucune promesse relevée</Nothing>;
  const kept = all.filter((i) => i.x.state === "tenue");
  return (
    <div className="flex flex-col gap-6">
      <Lead>Ce qui avait été promis ou annoncé et que les news disent fait. Le bilan en tête compte toutes les promesses des dossiers analysés.</Lead>
      <Ledger items={all} today={today} />
      {kept.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {kept.map(({ d: x, x: pr }, i) => (
            <Row key={`${x.id}-${i}`} icon={<IconCheck />} aside={pr.due ? `prévue le ${fmtDate(pr.due)}` : undefined}>
              <span className="text-sm text-fg">{fr(pr.what)}</span>
              <DossierRef d={x} base={p.base} />
            </Row>
          ))}
        </ul>
      ) : (
        <Empty>Aucune promesse tenue pour l&apos;instant parmi les {plural(all.length, "promesse")} relevées. {d.list.length < 10 ? EMPTY_NOTE : ""}</Empty>
      )}
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Rencontres différées : les rendez-vous annoncés qui attendent encore, datés d'abord, puis sans date */
export async function DiffereesView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const today = todayIso();
  const waiting = flat(d.list, (a) => a.promises).filter((i) => effective(i.x, today) === "en_attente");
  const dated = waiting.filter((i) => i.x.due).sort((a, b) => a.x.due!.localeCompare(b.x.due!));
  const undated = waiting.filter((i) => !i.x.due).sort((a, b) => byImportance(a.d.best, b.d.best));
  if (!waiting.length) return <Nothing d={d}>Aucun rendez-vous en attente</Nothing>;
  const List = ({ items, icon }: { items: Item<Promise_>[]; icon: React.ReactNode }) => (
    <ul className="m-0 flex list-none flex-col p-0">
      {items.map(({ d: x, x: pr }, i) => (
        <Row key={`${x.id}-${i}`} icon={icon} aside={pr.due ? dueLabel(pr.due, today) : undefined}>
          {pr.due && <span className="text-xs text-accent-fg tabular-nums">{fmtDate(pr.due)}</span>}
          <span className="text-sm text-fg">{fr(pr.what)}</span>
          <DossierRef d={x} base={p.base} />
        </Row>
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col gap-6">
      <Lead>Les suites annoncées qui n&apos;ont pas encore eu lieu&nbsp;: auditions, sorties, votes, réponses promises. Celles qui ont une date, dans l&apos;ordre, puis celles qu&apos;on attend sans savoir quand.</Lead>
      <section aria-labelledby="datees" className="flex flex-col gap-1">
        <h2 id="datees" className="m-0 font-sans text-lg/7 font-semibold">
          Avec une date <span className="text-subtle">{dated.length}</span>
        </h2>
        {dated.length ? <List items={dated} icon={<IconKeyDate />} /> : <p className="m-0 py-3 text-sm text-muted">Aucun rendez-vous daté pour l&apos;instant.</p>}
      </section>
      <section aria-labelledby="sans-date" className="flex flex-col gap-1">
        <h2 id="sans-date" className="m-0 font-sans text-lg/7 font-semibold">
          Sans date <span className="text-subtle">{undated.length}</span>
        </h2>
        {undated.length ? <List items={undated} icon={<IconClock />} /> : <p className="m-0 py-3 text-sm text-muted">Toutes les suites attendues ont une date.</p>}
      </section>
      <Note>Une suite dont la date est passée sans nouvelles passe dans la vue Promesses échues.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── Décisions ─────────────

/** Décision en vigueur : ce qui s'applique aujourd'hui, affaire par affaire */
export async function EnVigueurView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const list = d.list.filter((x) => x.a.decisions.some((y) => y.state === "en_vigueur")).slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune décision en vigueur</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Les décisions prises et appliquées dans les affaires en cours&nbsp;: règles, interdictions, nominations, autorisations. Ce qui est seulement proposé est dans la vue Du papier à l&apos;usage.</Lead>
      <Cards>
        {list.map((x) => (
          <Card key={x.id}>
            <DossierHead d={x} base={p.base} />
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 pl-4">
              {x.a.decisions
                .filter((y) => y.state === "en_vigueur")
                .map((y, i) => (
                  <li key={i} className="flex gap-2 text-sm text-body">
                    <span className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true">
                      <IconCheck size={14} />
                    </span>
                    {fr(y.what)}
                  </li>
                ))}
            </ul>
          </Card>
        ))}
      </Cards>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Décisions annulées : ce qui a été décidé puis défait, avec ce qui s'applique désormais */
export async function AnnuleesView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const list = d.list.filter((x) => x.a.decisions.some((y) => y.state === "annulee"));
  if (!list.length) return <Nothing d={d}>Aucune décision annulée</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Les décisions qui ont été retirées, suspendues ou renversées. À côté, ce qui s&apos;applique désormais dans la même affaire, pour mettre à jour ce qu&apos;on croyait savoir.</Lead>
      <Cards>
        {list.map((x) => {
          const now = x.a.decisions.filter((y) => y.state === "en_vigueur");
          return (
            <Card key={x.id}>
              <DossierHead d={x} base={p.base} />
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 pl-4">
                {x.a.decisions
                  .filter((y) => y.state === "annulee")
                  .map((y, i) => (
                    <li key={i} className="flex gap-2 text-sm text-muted">
                      <span className="mt-0.5 shrink-0 text-rose-300" aria-hidden="true">
                        <IconClose size={14} />
                      </span>
                      <span>
                        <span className="sr-only">Annulée&nbsp;: </span>
                        <span className="line-through decoration-rose-300/60">{fr(y.what)}</span>
                      </span>
                    </li>
                  ))}
              </ul>
              {now.length > 0 && (
                <div className="flex flex-col gap-1 pl-4">
                  <span className="text-xs text-subtle">Désormais en vigueur</span>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {now.map((y, i) => (
                      <li key={i} className="flex gap-2 text-sm text-body">
                        <span className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true">
                          <IconCheck size={14} />
                        </span>
                        {fr(y.what)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          );
        })}
      </Cards>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Du papier à l'usage : ce qui n'est que proposé face à ce qui s'applique déjà, par affaire */
export async function PapierUsageView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const has = (x: DA, s: Decision["state"]) => x.a.decisions.some((y) => y.state === s);
  const list = d.list
    .filter((x) => has(x, "proposee") || has(x, "en_vigueur"))
    .sort((a, b) => Number(has(b, "proposee")) - Number(has(a, "proposee")) || Number(has(b, "proposee") && has(b, "en_vigueur")) - Number(has(a, "proposee") && has(a, "en_vigueur")) || byImportance(a.best, b.best))
    .slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune décision proposée ni en vigueur</Nothing>;
  const proposed = list.reduce((s, x) => s + x.a.decisions.filter((y) => y.state === "proposee").length, 0);
  const Col = ({ x, s, label }: { x: DA; s: Decision["state"]; label: string }) => {
    const items = x.a.decisions.filter((y) => y.state === s);
    return (
      <div className="flex flex-1 flex-col gap-1.5 rounded-lg border border-line p-3">
        <span className="text-xs text-subtle">{label}</span>
        {items.length ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {items.map((y, i) => (
              <li key={i} className={`text-sm ${s === "proposee" ? "text-muted" : "text-body"}`}>
                {fr(y.what)}
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-sm text-subtle">Rien</span>
        )}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-5">
      <Lead>
        À gauche, ce qui n&apos;est encore que proposé ou annoncé (projets de loi, plans, intentions). À droite, ce qui s&apos;applique déjà. {plural(proposed, "décision")} encore sur le papier dans ces affaires.
      </Lead>
      <Cards>
        {list.map((x) => (
          <Card key={x.id}>
            <DossierHead d={x} base={p.base} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Col x={x} s="proposee" label="Sur le papier" />
              <Col x={x} s="en_vigueur" label="En usage" />
            </div>
          </Card>
        ))}
      </Cards>
      <Note>Quand une proposition passe en vigueur, elle change de colonne à la prochaine analyse du dossier.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}
