/**
 * Vues du groupe C, paquet 2 (2026-11-29) : « passe par dossier ».
 * Elles lisent public.dossier_analysis, remplie à la notation depuis le 29/11 (étape 8 bis, migration 0040) :
 * liens entre épisodes, apport de chaque news, questions ouvertes, promesses, précédents, décisions.
 * Seuls les dossiers qui ont une news sur la période (et le thème) sont lus, 80 au plus.
 * Chaque analyse est revalidée une fois à la lecture (loadAnalyses), avec les règles de la migration 0040 ;
 * une analyse mal formée est écartée et comptée, jamais lue comme une analyse vide.
 * Composants serveur ; tout texte venu de l'IA est affiché comme texte, jamais comme HTML.
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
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
const NB = " ";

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

const EMPTY_NOTE = `L'analyse des dossiers se remplit à chaque tri depuis le 29/11${NB}; reviens dans quelques heures.`;

/** Date réelle du calendrier, comme collector/ai/fields.ts et la migration 0040 : AAAA-MM-JJ, ou aussi AAAA-MM si month (1900 à 2100) */
function isDate(v: unknown, month: boolean): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v);
  if (!m || (!m[3] && !month)) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12) return false;
  if (!m[3]) return true;
  const d = Number(m[3]);
  return d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Date du jour à Paris, au format AAAA-MM-JJ */
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
/** « 12 nov. » (ou « 12 nov. 2025 » hors de l'année en cours) ; « novembre 2026 » pour une date AAAA-MM. Dates déjà validées. */
function fmtDate(d: string): string {
  const year = todayIso().slice(0, 4);
  if (d.length === 7) return new Date(`${d}-01T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", month: "long", year: "numeric" });
  const x = new Date(`${d}T12:00:00Z`);
  return x.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", ...(d.slice(0, 4) === year ? {} : { year: "numeric" }) });
}
/** Jours entiers de a à b (dates validées AAAA-MM-JJ ; une date AAAA-MM compte pour le 1er du mois) */
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b.length === 7 ? `${b}-01` : b}T12:00:00Z`) - Date.parse(`${a.length === 7 ? `${a}-01` : a}T12:00:00Z`)) / DAY);
const fmtNewsDay = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "date inconnue" : new Date(t).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "short" });
};

// ───────────── Lecture de l'analyse ─────────────

type Relation = "reponse" | "suite" | "decision" | "contredit" | "precise";
type LinkA = { from: number; to: number; relation: Relation };
type Promise_ = { what: string; due: string | null; state: "en_attente" | "tenue" | "echue" };
type Decision = { what: string; state: "en_vigueur" | "annulee" | "proposee" };
type Precedent = { what: string; date: string };
type Analysis = { links: LinkA[]; contribution: Map<number, string>; questions: string[]; promises: Promise_[]; precedents: Precedent[]; decisions: Decision[] };
/** Un dossier de la période et son analyse ; best : son actualité la plus importante sur la période */
type DA = { id: number; name: string; best: ViewRow; inPeriod: number; analyzedAt: string; a: Analysis };
/** inView : l'actualité fait partie de la sélection affichée (période, thème et filtres de la page) */
type NewsLite = { id: number; title: string; first_at: string; category: string | null; inView: boolean };
type Loaded = {
  list: DA[];
  /** Dossiers actifs sur la période (et le thème), dossiers consultés (les plus importants, DOSSIERS_MAX au plus) */
  active: Set<number>;
  read: Set<number>;
  /** Dossiers dont l'analyse a été écartée car mal formée */
  invalid: Set<number>;
  news: Map<number, NewsLite>;
  error: boolean;
  /** Un lot de titres d'actualités n'a pas pu être lu : les analyses restent affichées */
  newsError: boolean;
};

const RELATIONS: Relation[] = ["reponse", "suite", "decision", "contredit", "precise"];
// Maxima de la migration 0040 (_check_dossier_analysis, _dossier_shown)
const MAX = { links: 12, contribution: 12, questions: 3, promises: 10, precedents: 2, decisions: 10, text: 200 };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysIn = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));
const isNil = (v: unknown) => v === undefined || v === null;
/** Texte non blanc d'au plus max caractères (points de code, comme length() en base) */
const text = (v: unknown): string | null => (typeof v === "string" && /\S/.test(v) && [...v].length <= MAX.text ? v.trim() : null);
/** Identifiant de news ou de dossier : entier positif d'au plus 18 chiffres, sûr en JavaScript */
const id = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);
/** Tableau d'au plus max éléments ; absent ou null vaut vide (comme _ai_arr) ; sinon null (analyse invalide) */
const list = (v: unknown, max: number): unknown[] | null => (isNil(v) ? [] : Array.isArray(v) && v.length <= max ? v : null);
const oneOf = <T extends string>(v: unknown, vals: readonly T[]): T | null => (typeof v === "string" && (vals as readonly string[]).includes(v) ? (v as T) : null);

/**
 * Validation d'une analyse, comme la base : objet, clés connues, tableaux bornés, éléments bien formés, dates réelles.
 * La moindre entorse rend l'analyse invalide (null) ; une analyse valide peut avoir des tableaux vides.
 */
function parse(raw: unknown): Analysis | null {
  if (!isObj(raw) || !keysIn(raw, ["links", "contribution", "open_questions", "promises", "precedents", "decisions"])) return null;
  const rawLinks = list(raw.links, MAX.links);
  const rawContrib = Array.isArray(raw.contribution) && raw.contribution.length <= MAX.contribution ? raw.contribution : null;
  const rawQuestions = list(raw.open_questions, MAX.questions);
  const rawPromises = list(raw.promises, MAX.promises);
  const rawPrecedents = list(raw.precedents, MAX.precedents);
  const rawDecisions = list(raw.decisions, MAX.decisions);
  if (!rawLinks || !rawContrib || !rawQuestions || !rawPromises || !rawPrecedents || !rawDecisions) return null;

  const links: LinkA[] = [];
  const froms = new Set<number>();
  for (const e of rawLinks) {
    if (!isObj(e) || !keysIn(e, ["from", "to", "relation"])) return null;
    const from = id(e.from);
    const to = id(e.to);
    const relation = oneOf(e.relation, RELATIONS);
    // Un seul lien par actualité, vers une autre actualité (la base impose aussi qu'elle soit antérieure)
    if (!from || !to || !relation || from === to || froms.has(from)) return null;
    froms.add(from);
    links.push({ from, to, relation });
  }
  const contribution = new Map<number, string>();
  for (const e of rawContrib) {
    if (!isObj(e) || !keysIn(e, ["id", "new"])) return null;
    const n = id(e.id);
    const t = text(e.new);
    if (!n || !t || contribution.has(n)) return null;
    contribution.set(n, t);
  }
  const questions: string[] = [];
  for (const q of rawQuestions) {
    const t = text(q);
    if (!t) return null;
    questions.push(t);
  }
  const promises: Promise_[] = [];
  for (const e of rawPromises) {
    if (!isObj(e) || !keysIn(e, ["what", "due", "state"])) return null;
    const what = text(e.what);
    const state = oneOf(e.state, ["en_attente", "tenue", "echue"] as const);
    if (!what || !state || !(isNil(e.due) || isDate(e.due, false))) return null;
    promises.push({ what, state, due: isNil(e.due) ? null : (e.due as string) });
  }
  const precedents: Precedent[] = [];
  for (const e of rawPrecedents) {
    if (!isObj(e) || !keysIn(e, ["what", "date"])) return null;
    const what = text(e.what);
    if (!what || !isDate(e.date, true)) return null;
    precedents.push({ what, date: e.date });
  }
  const decisions: Decision[] = [];
  for (const e of rawDecisions) {
    if (!isObj(e) || !keysIn(e, ["what", "state"])) return null;
    const what = text(e.what);
    const state = oneOf(e.state, ["en_vigueur", "annulee", "proposee"] as const);
    if (!what || !state) return null;
    decisions.push({ what, state });
  }
  return { links, contribution, questions, promises, precedents, decisions };
}

/**
 * Analyses des dossiers actifs sur la période (les plus importants d'abord, DOSSIERS_MAX au plus).
 * withNews : charge aussi le titre et la date des actualités citées par l'analyse, y compris celles hors de la sélection.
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
  const out: Loaded = { list: [], active: new Set(best.keys()), read: new Set(ids), invalid: new Set(), news: new Map(), error: false, newsError: false };
  if (!ids.length) return out;
  const order = new Map(ids.map((x, i) => [x, i]));
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("dossier_analysis").select("dossier_id, analysis, analyzed_at").in("dossier_id", part);
    if (error) return { ...out, list: [], error: true };
    for (const d of (data ?? []) as { dossier_id: number; analysis: unknown; analyzed_at: string }[]) {
      const b = best.get(d.dossier_id);
      if (!b) continue;
      const a = parse(d.analysis);
      if (!a) {
        out.invalid.add(d.dossier_id);
        continue;
      }
      out.list.push({ id: d.dossier_id, name: dossiers.get(d.dossier_id) ?? b.title_fr ?? "Dossier sans titre", best: b, inPeriod: count.get(d.dossier_id) ?? 0, analyzedAt: d.analyzed_at, a });
    }
  }
  out.list.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  if (!withNews) return out;
  for (const r of rows) out.news.set(r.id, { id: r.id, title: r.shown ?? r.title_fr ?? "Sans titre", first_at: r.first_at, category: r.category, inView: true });
  // Au plus 80 dossiers × (12 apports + 24 bouts de liens) : le nombre de lots reste borné
  const wanted = new Set<number>();
  for (const d of out.list) {
    for (const n of d.a.contribution.keys()) wanted.add(n);
    for (const l of d.a.links) wanted.add(l.from).add(l.to);
  }
  const missing = [...wanted].filter((n) => !out.news.has(n));
  for (const part of chunks(missing)) {
    const { data, error } = await supabase.from("clusters").select(`id, title_fr, first_at, category, ${TITLE_EXTRA}`).in("id", part);
    if (error) {
      out.newsError = true;
      continue;
    }
    for (const c of await withShown((data ?? []) as (TitleFields & { id: number; title_fr: string | null; first_at: string; category: string | null })[]))
      out.news.set(c.id, { id: c.id, title: c.shown ?? "Sans titre", first_at: c.first_at, category: c.category, inView: false });
  }
  return out;
}

/** Dossiers consultés qui n'ont pas encore d'analyse (ni valide ni écartée) */
const pending = (d: Loaded) => d.read.size - d.list.length - d.invalid.size;
const invalidNote = (d: Loaded) => (d.invalid.size ? ` ${plural(d.invalid.size, "analyse mal formée a été écartée", "analyses mal formées ont été écartées")}.` : "");

/** États communs : erreur, aucun dossier, analyse pas encore faite. Renvoie null quand la vue peut s'afficher. */
function guard(d: Loaded, scope: string): React.ReactNode | null {
  if (d.error) return <Empty>L&apos;analyse des dossiers n&apos;a pas pu être lue. Réessaie dans un instant.</Empty>;
  if (!d.active.size) return <Empty>Aucun dossier {scope}. Les dossiers se forment à la notation, dès qu&apos;une affaire a au moins deux actualités.</Empty>;
  if (!d.list.length)
    return (
      <Empty>
        {d.active.size > DOSSIERS_MAX
          ? `Aucune analyse trouvée parmi les ${DOSSIERS_MAX} dossiers consultés (les plus importants des ${d.active.size} dossiers actifs ${scope}).`
          : `Aucun des ${plural(d.active.size, "dossier")} ${scope} n'a encore d'analyse.`}
        {invalidNote(d)} {pending(d) > 0 ? EMPTY_NOTE : ""}
      </Empty>
    );
  return null;
}
/** Rien à montrer pour cette vue, alors que des dossiers sont analysés */
const Nothing = ({ d, children }: { d: Loaded; children: React.ReactNode }) => (
  <Empty>
    {children} dans les dossiers analysés ({d.list.length.toLocaleString("fr-FR")}). {pending(d) > 0 ? EMPTY_NOTE : ""}
  </Empty>
);
const Coverage = ({ d, scope }: { d: Loaded; scope: string }) => {
  const wait = pending(d);
  const out = d.active.size - d.read.size;
  return (
    <Note>
      {plural(d.list.length, "dossier analysé", "dossiers analysés")} sur {plural(d.read.size, "dossier consulté", "dossiers consultés")}
      {out > 0 ? ` (les ${DOSSIERS_MAX} plus importants des ${d.active.size} dossiers actifs ${scope} ; les ${out} autres ne sont pas lus ici)` : ` ${scope}`}. L&apos;analyse est faite par l&apos;IA à la notation et refaite quand le dossier reçoit une actualité
      {wait > 0 ? ` ; ${plural(wait, "dossier consulté attend", "dossiers consultés attendent")} encore la sienne` : ""}.{invalidNote(d)}
      {d.newsError ? " Certains titres d'actualités n'ont pas pu être lus." : ""}
    </Note>
  );
};
/** Plafond d'affichage annoncé : « 30 dossiers affichés sur 42 » */
const Capped = ({ shown, total, what = ["dossier affiché", "dossiers affichés"] }: { shown: number; total: number; what?: [string, string] }) =>
  total > shown ? (
    <Note>
      {plural(shown, what[0], what[1])} sur {total.toLocaleString("fr-FR")}, les plus importants d&apos;abord.
    </Note>
  ) : null;
const DossierHead = ({ d, base, extra }: { d: DA; base: ViewBase; extra?: React.ReactNode }) => (
  <div className="flex flex-col gap-0.5">
    <h2 className="m-0 font-serif text-lg/6 font-semibold">
      <Link href={loupeDossier(base, d.id)} className="flex items-baseline gap-2 text-fg hover:text-accent-fg">
        <Dot slug={d.best.category} />
        {fr(d.name)}
      </Link>
    </h2>
    <span className="pl-4 text-xs text-subtle">
      {plural(d.inPeriod, "actualité")} sur la période{extra ? <> · {extra}</> : null}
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
/** Tri par échéance : les dates d'abord, dans l'ordre ; sans date à la fin */
const byDue = (a: Item<Promise_>, b: Item<Promise_>) => (a.x.due && b.x.due ? a.x.due.localeCompare(b.x.due) : a.x.due ? -1 : b.x.due ? 1 : 0);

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
/** Repère visible indépendant de la couleur, repris dans la légende */
const REL_CODE: Record<Relation | "depart", string> = { depart: "·", suite: "S", precise: "P", reponse: "R", decision: "D", contredit: "C" };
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
    <span className="text-subtle">Actualité indisponible</span>
  );

/** Tri chronologique : dates valides d'abord, inconnues à la fin, égalités par id */
function byFirstAt(a: NewsLite, b: NewsLite): number {
  const x = Date.parse(a.first_at);
  const y = Date.parse(b.first_at);
  const okX = !Number.isNaN(x);
  const okY = !Number.isNaN(y);
  if (okX && okY && x !== y) return x - y;
  if (okX !== okY) return okX ? -1 : 1;
  return a.id - b.id;
}
/** Épisodes d'un dossier : ceux de l'analyse dont l'actualité a pu être lue, dans l'ordre chronologique */
function episodes(d: DA, news: Map<number, NewsLite>): NewsLite[] {
  const ids = new Set<number>([...d.a.contribution.keys(), ...d.a.links.flatMap((l) => [l.from, l.to])]);
  return [...ids]
    .map((n) => news.get(n))
    .filter((n): n is NewsLite => !!n)
    .sort(byFirstAt);
}
const NoEpisodes = () => <p className="m-0 pl-4 text-sm text-subtle">Épisodes indisponibles&nbsp;: les actualités citées par l&apos;analyse n&apos;ont pas pu être lues.</p>;

/** loop : l'épisode fait partie d'un cycle de liens, placé en tête faute d'ordre */
type Node = { id: number; rel: Relation | null; loop: boolean; kids: Node[] };
/** Arbre des liens : chaque actualité est placée sous celle à laquelle elle se rattache ; sans lien, c'est un départ */
function tree(d: DA, news: Map<number, NewsLite>): Node[] {
  const eps = episodes(d, news);
  const up = new Map(d.a.links.map((l) => [l.from, l.to]));
  // Cycles : en remontant les liens depuis un épisode, on revient à lui
  const inLoop = (start: number) => {
    const seen = new Set<number>();
    for (let cur = up.get(start); cur !== undefined && !seen.has(cur); cur = up.get(cur)) {
      if (cur === start) return true;
      seen.add(cur);
    }
    return false;
  };
  const rel = new Map(d.a.links.map((l) => [l.from, l.relation]));
  const nodes = new Map<number, Node>(eps.map((n) => [n.id, { id: n.id, rel: rel.get(n.id) ?? null, loop: inLoop(n.id), kids: [] }]));
  const roots: Node[] = [];
  for (const n of eps) {
    const node = nodes.get(n.id)!;
    const to = up.get(n.id);
    const parent = to !== undefined && !node.loop ? nodes.get(to) : undefined;
    if (parent) parent.kids.push(node);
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
                {n.loop && <span className="rounded-full border border-dashed border-line-strong px-2 text-[11px]/5">Ordre indéterminé</span>}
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

/** Ricochets : comment les épisodes de chaque affaire se rattachent les uns aux autres */
export async function RicochetsView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const strong = (x: DA) => x.a.links.filter((l) => l.relation !== "suite" && l.relation !== "precise").length;
  const all = d.list.filter((x) => x.a.links.length > 0).sort((a, b) => Number(strong(b) > 0) - Number(strong(a) > 0) || byImportance(a.best, b.best));
  const list = all.slice(0, 15);
  if (!list.length) return <Nothing d={d}>Aucun lien entre épisodes</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>
        Chaque épisode est placé sous celui auquel il se rattache, selon l&apos;IA. D&apos;abord les affaires où une actualité répond à une autre, la contredit ou rapporte une décision, puis celles faites de simples suites.
      </Lead>
      <Cards>
        {list.map((x) => {
          const roots = tree(x, d.news);
          return (
            <Card key={x.id}>
              <DossierHead d={x} base={p.base} extra={plural(x.a.links.length, "lien")} />
              {roots.length ? <Branch nodes={roots} depth={0} d={x} news={d.news} base={p.base} /> : <NoEpisodes />}
            </Card>
          );
        })}
      </Cards>
      <Capped shown={list.length} total={all.length} />
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Suites par dossier : la nature des liens de chaque affaire, en bande de cases */
export async function SuitesView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const all = d.list.filter((x) => x.a.links.length > 0);
  const list = all.slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune suite reliée</Nothing>;
  const total = new Map<Relation, number>(RELATIONS.map((r) => [r, 0]));
  for (const x of list) for (const l of x.a.links) total.set(l.relation, (total.get(l.relation) ?? 0) + 1);
  const sum = [...total.values()].reduce((a, b) => a + b, 0);
  const order: Relation[] = ["suite", "precise", "reponse", "decision", "contredit"];
  return (
    <div className="flex flex-col gap-6">
      <Lead>
        Vue d&apos;essai. Chaque case est une actualité de l&apos;affaire, dans l&apos;ordre de parution, marquée selon son lien avec l&apos;épisode auquel elle se rattache (indiqué au survol). Les couleurs et les lettres distinguent les suites, les précisions, les réponses, les décisions et les contradictions.
      </Lead>
      <section aria-labelledby="suites-total" className="flex flex-col gap-2">
        <h2 id="suites-total" className="m-0 font-sans text-sm font-semibold">
          Liens dans les dossiers affichés&nbsp;: {sum.toLocaleString("fr-FR")}
        </h2>
        <div className="flex h-3 overflow-hidden rounded-full bg-line/40" aria-hidden="true">
          {order.map((r) => (total.get(r) ? <span key={r} className={REL_COLOR[r]} style={{ width: `${(100 * (total.get(r) ?? 0)) / sum}%` }} /> : null))}
        </div>
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted">
          {order.map((r) => (
            <li key={r} className="flex items-center gap-1.5">
              <span className={`inline-flex size-4 items-center justify-center rounded-sm text-[10px] font-semibold text-fg ${REL_COLOR[r]}`} aria-hidden="true">
                {REL_CODE[r]}
              </span>
              {REL_LABEL[r]} <span className="tabular-nums text-subtle">{total.get(r)}</span>
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className={`inline-flex size-4 items-center justify-center rounded-sm text-[10px] font-semibold text-fg ${REL_COLOR.depart}`} aria-hidden="true">
              {REL_CODE.depart}
            </span>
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
              {eps.length ? (
                <ol className="m-0 flex list-none flex-wrap gap-1 p-0 pl-4">
                  {eps.map((n) => {
                    const l = up.get(n.id);
                    const target = l ? d.news.get(l.to) : undefined;
                    const what = l
                      ? `${REL_LABEL[l.relation]}${NB}: ${fr(n.title)}, rattachée à «${NB}${target ? fr(target.title) : "actualité indisponible"}${NB}»`
                      : `Départ${NB}: ${fr(n.title)}`;
                    const status = n.inView ? "" : ", hors de la sélection affichée";
                    return (
                      <li key={n.id}>
                        <Link
                          href={loupeNews(p.base, n.id)}
                          title={`${what}${status}`}
                          className={`flex h-6 w-8 items-center justify-center rounded text-[10px] font-semibold text-fg ${REL_COLOR[l?.relation ?? "depart"]} ${n.inView ? "" : "border border-dashed border-fg/70 opacity-60"} hover:ring-2 hover:ring-accent/60`}
                        >
                          <span aria-hidden="true">{REL_CODE[l?.relation ?? "depart"]}</span>
                          <span className="sr-only">
                            {fmtNewsDay(n.first_at)}, {what}
                            {status}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <NoEpisodes />
              )}
            </li>
          );
        })}
      </ul>
      <Note>Cases pâles à bord pointillé&nbsp;: actualités hors de la sélection affichée (avant la période, d&apos;un autre thème ou écartées du tri). La nature de chaque lien est lue par l&apos;IA sur les 12 dernières actualités du dossier.</Note>
      <Capped shown={list.length} total={all.length} />
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Rédactions d'une actualité, lues à part pour qu'une actualité très couverte n'évince pas les autres */
const WHO_MAX = 200;
type Who = { names: string[]; more: boolean } | null;
async function newsrooms(p: ViewProps, ids: number[]): Promise<Map<number, Who>> {
  type A = { origin_name: string | null; mentions: { sources: { name: string | null; kind: string } | { name: string | null; kind: string }[] | null }[] | null };
  const clean = (s: string | null | undefined) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
  const res = await Promise.all(
    ids.map(async (n) => {
      const { data, error } = await p.supabase.from("articles").select("origin_name, mentions(sources(name, kind))").eq("cluster_id", n).order("id").limit(WHO_MAX);
      if (error) return [n, null] as const;
      const seen = new Set<string>();
      const names: string[] = [];
      for (const a of (data ?? []) as A[]) {
        const s = (a.mentions ?? []).flatMap((m) => (Array.isArray(m.sources) ? m.sources : m.sources ? [m.sources] : []));
        // Le média d'origine (Google News), sinon la source RSS, sinon la première source : première valeur non vide
        const name = [a.origin_name, s.find((x) => x.kind === "rss")?.name, ...s.map((x) => x.name)].map(clean).find((x) => x);
        if (!name) continue;
        const key = name.toLocaleLowerCase("fr-FR");
        if (seen.has(key)) continue;
        seen.add(key);
        names.push(name);
      }
      return [n, { names, more: (data ?? []).length >= WHO_MAX }] as const;
    }),
  );
  return new Map(res);
}

/** À la barre : les actualités qu'une autre contredit selon l'IA, face à face, avec les rédactions qui les ont publiées */
export async function BarreView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const all = flat(d.list, (a) => a.links.filter((l) => l.relation === "contredit"));
  const pairs = all.slice(0, 20);
  if (!pairs.length) return <Nothing d={d}>Aucune actualité qui en contredit une autre</Nothing>;
  const who = await newsrooms(p, [...new Set(pairs.flatMap(({ x }) => [x.from, x.to]))]);
  const Side = ({ id: n0, label, d: x }: { id: number; label: string; d: DA }) => {
    const n = d.news.get(n0);
    const w = who.get(n0);
    return (
      <div className="flex flex-1 flex-col gap-1.5 rounded-lg border border-line p-3">
        <span className="text-xs text-subtle">
          {label}
          {n ? ` · ${fmtNewsDay(n.first_at)}` : ""}
        </span>
        <span className="text-sm font-semibold text-fg">{fr(x.a.contribution.get(n0) ?? n?.title ?? "Actualité indisponible")}</span>
        <span className="text-xs">
          <NewsTitle n={n} base={p.base} />
        </span>
        {w === null ? (
          <span className="text-xs text-subtle">Rédactions indisponibles</span>
        ) : w && w.names.length > 0 ? (
          <span className="text-xs text-muted">
            Publié par {w.names.slice(0, 3).join(", ")}
            {w.names.length > 3 ? (w.more ? " et d'autres" : ` et ${plural(w.names.length - 3, "autre")}`) : w.more ? ", entre autres" : ""}
          </span>
        ) : null}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-5">
      <Lead>
        Les actualités qu&apos;une suite contredit, face à face. La contradiction est relevée par l&apos;IA, pas vérifiée. En gras, ce que chacune apporte selon l&apos;IA&nbsp;; en dessous, les rédactions qui ont publié chaque actualité.
      </Lead>
      <Cards>
        {pairs.map(({ d: x, x: l }) => (
          <Card key={`${x.id}-${l.from}`}>
            <DossierHead d={x} base={p.base} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Side id={l.to} label="D'abord" d={x} />
              <span className="flex items-center justify-center text-xs text-rose-300">contredite par</span>
              <Side id={l.from} label="Puis" d={x} />
            </div>
          </Card>
        ))}
      </Cards>
      <Capped shown={pairs.length} total={all.length} what={["contradiction affichée", "contradictions affichées"]} />
      <Note>Les auteurs exacts de chaque affirmation ne sont pas relevés&nbsp;: la vue montre les rédactions qui ont publié chaque actualité.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Apport propre : ce que chaque actualité ajoute à son affaire */
export async function ApportView(p: ViewProps) {
  const d = await loadAnalyses(p, true);
  const g = guard(d, p.scope);
  if (g) return g;
  const raw = p.params.dossier;
  if (raw !== undefined) {
    const asked = /^\d{1,18}$/.test(raw) ? id(Number(raw)) : null;
    if (asked == null) return <Empty>Identifiant de dossier invalide.</Empty>;
    const x = d.list.find((y) => y.id === asked);
    if (!x) {
      if (!d.active.has(asked)) return <Empty>Ce dossier n&apos;a aucune actualité {p.scope}.</Empty>;
      if (!d.read.has(asked)) return <Empty>Ce dossier n&apos;est pas parmi les {DOSSIERS_MAX} dossiers les plus importants {p.scope}, les seuls consultés ici.</Empty>;
      if (d.invalid.has(asked)) return <Empty>L&apos;analyse de ce dossier est mal formée et a été écartée.</Empty>;
      return (
        <Empty>
          Ce dossier n&apos;est pas encore analysé. {EMPTY_NOTE}
        </Empty>
      );
    }
    if (!x.a.contribution.size) return <Empty>Ce dossier est analysé, mais aucun apport n&apos;y est relevé.</Empty>;
  }
  const asked = raw !== undefined ? Number(raw) : null;
  const all = d.list.filter((x) => x.a.contribution.size > 0 && (asked == null || x.id === asked));
  const list = all.slice(0, 12);
  if (!list.length) return <Nothing d={d}>Aucun apport relevé</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Pour chaque affaire, ce que chaque actualité apporte de neuf selon l&apos;IA, en douze mots au plus, dans l&apos;ordre de parution. De quoi voir si la dernière actualité vaut la lecture.</Lead>
      <Cards>
        {list.map((x) => {
          const eps = episodes(x, d.news).filter((n) => x.a.contribution.has(n.id));
          return (
            <Card key={x.id}>
              <DossierHead d={x} base={p.base} />
              {eps.length ? (
                <ol className="m-0 flex list-none flex-col p-0">
                  {eps.map((n) => (
                    <li key={n.id} className="grid grid-cols-[4.5rem_1fr] gap-x-3 border-b border-line py-2 last:border-b-0">
                      <span className={`pt-0.5 text-xs tabular-nums ${n.inView ? "text-accent-fg" : "text-subtle"}`}>
                        {fmtNewsDay(n.first_at)}
                        {n.inView ? null : <span className="sr-only">, hors de la sélection affichée</span>}
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm text-fg">{fr(x.a.contribution.get(n.id)!)}</span>
                        <span className="text-xs">
                          <NewsTitle n={n} base={p.base} />
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <NoEpisodes />
              )}
            </Card>
          );
        })}
      </Cards>
      <Capped shown={list.length} total={all.length} />
      <Note>Dates en couleur&nbsp;: actualités de la sélection affichée. L&apos;IA lit les 12 dernières actualités de chaque dossier.</Note>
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
  const all = d.list.filter((x) => x.a.questions.length > 0);
  const list = all.slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune question ouverte</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Ce que les actualités ne disent pas encore selon l&apos;IA, affaire par affaire, de la plus importante à la moins importante. Les réponses viendront peut-être avec les prochaines actualités.</Lead>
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
      <Capped shown={list.length} total={all.length} />
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Précédents datés : les faits antérieurs qui éclairent les affaires du moment, sur une frise */
export async function PrecedentsView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const today = todayIso();
  // Un précédent daté après aujourd'hui n'en est pas un : écarté
  const items = flat(d.list, (a) => a.precedents)
    .filter((it) => daysFrom(it.x.date, today) >= 0)
    .sort((a, b) => (a.x.date < b.x.date ? -1 : a.x.date > b.x.date ? 1 : a.d.id - b.d.id));
  if (!items.length) return <Nothing d={d}>Aucun précédent daté</Nothing>;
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
                <Row key={`${x.id}-${i}`} icon={<IconMilestone />} aside={ago > 0 ? `il y a ${plural(ago, "jour")}` : pr.date.length === 7 ? "ce mois-ci" : "aujourd'hui"}>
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
  const late = all.filter((i) => effective(i.x, today) === "echue").sort(byDue);
  const soon = all.filter((i) => effective(i.x, today) === "en_attente" && i.x.due && daysFrom(today, i.x.due) <= 7).sort(byDue);
  if (!late.length && !soon.length) return <Nothing d={d}>Aucune promesse échue ni due dans la semaine</Nothing>;
  return (
    <div className="flex flex-col gap-6">
      <Lead>Ce qui avait été annoncé pour une date déjà passée sans que les articles du dossier ne disent que c&apos;est fait. Une promesse encore « en attente » dont la date est dépassée compte ici comme échue.</Lead>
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

/** Promesses tenues : les promesses que les articles du dossier disent réalisées */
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
      <Lead>Ce qui avait été promis ou annoncé et dont les articles du dossier confirment la réalisation, selon l&apos;IA. Le bilan en tête compte toutes les promesses des dossiers analysés.</Lead>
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
        <Empty>
          Aucune promesse tenue pour l&apos;instant parmi les {plural(all.length, "promesse relevée", "promesses relevées")}. {pending(d) > 0 ? EMPTY_NOTE : ""}
        </Empty>
      )}
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Rendez-vous à venir : les suites annoncées qui attendent encore, datées d'abord, puis sans date */
export async function DiffereesView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const today = todayIso();
  const waiting = flat(d.list, (a) => a.promises).filter((i) => effective(i.x, today) === "en_attente");
  const dated = waiting.filter((i) => i.x.due).sort(byDue);
  const undated = waiting.filter((i) => !i.x.due).sort((a, b) => byImportance(a.d.best, b.d.best));
  if (!waiting.length) return <Nothing d={d}>Aucune suite annoncée en attente</Nothing>;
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
        {dated.length ? <List items={dated} icon={<IconKeyDate />} /> : <p className="m-0 py-3 text-sm text-muted">Aucune suite datée pour l&apos;instant.</p>}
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
  const all = d.list.filter((x) => x.a.decisions.some((y) => y.state === "en_vigueur"));
  const list = all.slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune décision en vigueur</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Les décisions prises et appliquées dans les affaires en cours, selon l&apos;IA&nbsp;: règles, interdictions, nominations, autorisations. Ce qui est seulement proposé est dans la vue Du papier à l&apos;usage.</Lead>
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
      <Capped shown={list.length} total={all.length} />
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}

/** Décisions annulées : ce qui a été décidé puis défait, avec ce qui est en vigueur dans le même dossier */
export async function AnnuleesView(p: ViewProps) {
  const d = await loadAnalyses(p);
  const g = guard(d, p.scope);
  if (g) return g;
  const list = d.list.filter((x) => x.a.decisions.some((y) => y.state === "annulee"));
  if (!list.length) return <Nothing d={d}>Aucune décision annulée</Nothing>;
  return (
    <div className="flex flex-col gap-5">
      <Lead>Les décisions qui ont été retirées, suspendues ou renversées. À côté, ce qui est en vigueur dans le même dossier, pour mettre à jour ce qu&apos;on croyait savoir.</Lead>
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
                  <span className="text-xs text-subtle">En vigueur dans ce dossier</span>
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
  const all = d.list
    .filter((x) => has(x, "proposee") || has(x, "en_vigueur"))
    .sort((a, b) => Number(has(b, "proposee")) - Number(has(a, "proposee")) || Number(has(b, "proposee") && has(b, "en_vigueur")) - Number(has(a, "proposee") && has(a, "en_vigueur")) || byImportance(a.best, b.best));
  const list = all.slice(0, 30);
  if (!list.length) return <Nothing d={d}>Aucune décision proposée ni en vigueur</Nothing>;
  // Total sur toute la sélection, pas seulement les dossiers affichés
  const proposed = all.reduce((s, x) => s + x.a.decisions.filter((y) => y.state === "proposee").length, 0);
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
        Sur le papier, ce qui n&apos;est encore que proposé ou annoncé (projets de loi, plans, intentions). En usage, ce qui s&apos;applique déjà. Au total, {plural(proposed, "décision")} encore sur le papier
        (dossiers concernés&nbsp;: {all.length.toLocaleString("fr-FR")}).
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
      <Capped shown={list.length} total={all.length} />
      <Note>Quand une proposition passe en vigueur, elle change de colonne à la prochaine analyse du dossier.</Note>
      <Coverage d={d} scope={p.scope} />
    </div>
  );
}
