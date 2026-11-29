/**
 * Vues du groupe C, paquet 1a (2026-11-29) : les acteurs relevés par l'IA à chaque tri (clusters.ai_extra.actors).
 * Format validé par collector/ai/fields.ts et la migration 0040 : jusqu'à 5 { name, type: org|person, role }.
 * Seules les news triées depuis le 29/11 vers 03:00 UTC ont ces champs : chaque vue le dit quand ils manquent.
 * On ne lit ai_extra que pour les news de la période (par paquets d'identifiants), jamais toute la table.
 * Les lieux (places) sont dans ViewsLieux.tsx, qui reprend les outils communs exportés ici.
 * Composants serveur ; tout texte venu de l'IA est affiché comme texte, jamais comme HTML.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { IconEmpty, IconNext } from "@/components/Icons";
import { dayLabel, dayOf, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

// ───────────── Outils communs (aussi pour ViewsLieux.tsx) ─────────────

/** Espaces insécables du français devant : ; ? ! % » et après « */
export const fr = (s: string) => s.replace(/ ([:;?!%»])/g, " $1").replace(/« /g, "« ");
export const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !/[sxz]$/.test(w) ? (/[ae]u$/.test(w) ? "x" : "s") : ""}`;
/** Accord du verbe ou de l'adjectif : s(n, "tranche", "tranchent") */
export const s = (n: number, one: string, many: string) => (n > 1 ? many : one);
export const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
export const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
export const card = "rounded-xl border border-line bg-card p-4";
export const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
export const Failed = () => <Empty>{fr("Les acteurs et lieux n'ont pas pu être lus. Réessaie dans un instant.")}</Empty>;
export const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-xs text-subtle">{children}</p>;
export const Dot = ({ slug }: { slug: string | null }) => (
  <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />
);
export const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 items-baseline gap-2">
        <Dot slug={r.category} />
        {title(r)}
      </span>
      {note && <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
    </Link>
  </li>
);
export const catName = (cats: ViewProps["cats"], slug: string | null) => (slug ? cats.find((c) => c.slug === slug)?.name ?? slug : "Sans thème");

/** Nom comparable : minuscules, sans accents ni ponctuation, sans suffixes de société (« OpenAI Inc » = « OpenAI ») */
const SUFFIX = /\b(?:inc|incorporated|ltd|limited|llc|corp|corporation|co|company|sa|sas|gmbh|plc|ag|group|groupe|holdings?)\b/g;
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export function keyOf(name: string): string {
  const k = plain(name).replace(/[^\p{L}\p{N}]+/gu, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
  return k || plain(name).trim();
}
/** Identifiant d'URL (a, b : [a-z0-9-], 32 caractères au plus) ; un nom sans lettre latine reçoit une empreinte */
export function slugOf(key: string): string {
  const s = key.replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 32).replace(/-+$/, "");
  if (s) return s;
  let h = 7;
  for (const c of key) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return `n${h.toString(36)}`;
}
const most = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const bump = <K,>(m: Map<K, number>, k: K, n = 1) => m.set(k, (m.get(k) ?? 0) + n);

export type ActorType = "org" | "person" | null;
export type Actor = { name: string; key: string; type: ActorType; role: string | null; raw: string | null };
export type PlaceKind = "pays" | "ville" | "region" | null;
export type PlaceHow = "siege" | "concerne" | "marche" | null;
export type Place = { name: string; key: string; kind: PlaceKind; how: PlaceHow };
export type Extra = { actors: Actor[]; places: Place[]; nature: string | null };
export type ExtraData = {
  byId: Map<number, Extra>;
  /** News de la période qui ont leurs champs, les plus importantes d'abord */
  rows: ViewRow[];
  read: number;
  total: number;
  error: boolean;
};

/** Marge avant la mise en route (29/11 vers 03:00 UTC) : les news plus récentes sont lues en premier */
const EXTRA_SINCE = Date.parse("2026-11-28T21:00:00Z");
const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : []);

/** Acteurs et lieux des news de la période (900 au plus), lus par paquets d'identifiants */
export async function extraData(supabase: ViewProps["supabase"], rows: ViewRow[], max = 900): Promise<ExtraData> {
  const recent = (r: ViewRow) => Number(t(r) >= EXTRA_SINCE);
  const picked = [...rows].sort((a, b) => recent(b) - recent(a) || byImportance(a, b)).slice(0, max);
  const out: ExtraData = { byId: new Map(), rows: [], read: picked.length, total: rows.length, error: true };
  for (const part of chunks(picked.map((r) => r.id))) {
    const { data, error } = await supabase
      .from("clusters")
      .select("id, actors:ai_extra->actors, places:ai_extra->places, nature:ai_extra->money->>nature")
      .in("id", part)
      .not("ai_extra", "is", null);
    if (error) return out;
    for (const x of (data ?? []) as unknown as { id: number; actors: unknown; places: unknown; nature: unknown }[]) {
      const actors: Actor[] = [];
      const seen = new Set<string>();
      for (const a of list(x.actors)) {
        const name = str(a.name);
        if (!name) continue;
        const key = keyOf(name);
        if (seen.has(key)) continue;
        seen.add(key);
        const raw = str(a.role, 80);
        actors.push({ name, key, type: a.type === "org" || a.type === "person" ? a.type : null, role: raw?.toLowerCase() ?? null, raw });
      }
      const places: Place[] = [];
      for (const p of list(x.places)) {
        const name = str(p.name);
        if (!name) continue;
        const kind = p.kind === "pays" || p.kind === "ville" || p.kind === "region" ? p.kind : null;
        const how = p.how === "siege" || p.how === "concerne" || p.how === "marche" ? p.how : null;
        places.push({ name, key: keyOf(name), kind, how });
      }
      out.byId.set(x.id, { actors, places, nature: str(x.nature, 20) });
    }
  }
  out.rows = picked.filter((r) => out.byId.has(r.id));
  out.error = false;
  return out;
}

export const WAIT = "Ces informations se remplissent à chaque tri depuis le 29/11 ; reviens dans quelques heures.";
/** État vide honnête : aucune news de la période n'a encore été triée avec ces champs */
export const Waiting = ({ d, scope }: { d: ExtraData; scope: string }) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">
    <IconEmpty size={22} />
    <p className="m-0">{fr(WAIT)}</p>
    <p className="m-0 text-xs text-subtle">{fr(d.total ? `Aucune des ${plural(d.total, "news")} ${scope} n'a encore ses acteurs et lieux.` : `Aucune news ${scope}.`)}</p>
  </div>
);
/** Combien de news de la période ont déjà leurs champs */
export const Cover = ({ d, scope, what = "Acteurs et lieux" }: { d: ExtraData; scope: string; what?: string }) => (
  <Note>
    {fr(
      `${what} relevés pour ${plural(d.byId.size, "news")} sur ${d.total} ${scope} : seules les news triées depuis le 29/11 au matin les ont.${
        d.read < d.total ? ` Lecture limitée aux ${d.read} plus récentes et importantes.` : ""
      }`,
    )}
  </Note>
);
/** Chargement commun : erreur, attente ou données */
export async function load(p: ViewProps): Promise<{ d: ExtraData; early: React.ReactNode | null }> {
  const d = await extraData(p.supabase, p.rows);
  if (d.error) return { d, early: <Failed /> };
  if (!d.byId.size) return { d, early: <Waiting d={d} scope={p.scope} /> };
  return { d, early: null };
}

/** Un acteur et toutes ses apparitions dans la période */
export type Mention = { r: ViewRow; role: string | null; raw: string | null; name: string };
export type Ent = { key: string; slug: string; name: string; type: ActorType; byNews: Map<number, Mention>; cats: Map<string | null, number> };
export function actorsOf(d: ExtraData): Ent[] {
  const by = new Map<string, Ent & { names: Map<string, number>; types: Map<string, number> }>();
  for (const r of d.rows) {
    for (const a of d.byId.get(r.id)?.actors ?? []) {
      const e = by.get(a.key) ?? { key: a.key, slug: slugOf(a.key), name: a.name, type: null, byNews: new Map(), cats: new Map(), names: new Map(), types: new Map() };
      bump(e.names, a.name);
      if (a.type) bump(e.types, a.type);
      if (!e.byNews.has(r.id)) {
        e.byNews.set(r.id, { r, role: a.role, raw: a.raw, name: a.name });
        bump(e.cats, r.category);
      }
      by.set(a.key, e);
    }
  }
  return [...by.values()]
    .map(({ names, types, ...e }) => ({ ...e, name: most(names) ?? e.name, type: (most(types) as ActorType) ?? null }))
    .sort((a, b) => b.byNews.size - a.byNews.size || a.name.localeCompare(b.name, "fr"));
}
const typeLabel = (x: ActorType) => (x === "person" ? "personne" : x === "org" ? "organisation" : "acteur");
const rolesOf = (e: Ent) => {
  const m = new Map<string, number>();
  for (const x of e.byNews.values()) if (x.role) bump(m, x.role);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

/** Employeur lu dans le rôle : « PDG d'OpenAI » donne { title: "PDG", org: "OpenAI" } */
const AFF = /(?:^|\s)(?:chez|du|des|de la|de l['’]|de|d['’])\s*(\p{Lu}[\p{L}\p{N}.&'’ -]*)$/u;
export function affiliation(src: string | null): { title: string; org: string } | null {
  // Casse d'origine du rôle : la majuscule signale un nom propre
  if (!src) return null;
  const m = AFF.exec(src);
  if (!m || m.index === undefined) return null;
  const org = m[1].trim();
  // Sigles qui ne sont pas des employeurs (« auteur de la PR »)
  if (org.length < 2 || /^(pr|api|ia|ai|ui|cli|sdk|faq|post|thread)$/i.test(org)) return null;
  return { title: src.slice(0, m.index).trim() || "membre", org };
}

const Themes = ({ e, cats }: { e: Ent; cats: ViewProps["cats"] }) => (
  <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
    {[...e.cats.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([c, n]) => (
        <span key={c ?? "-"} className="inline-flex items-center gap-1.5">
          <Dot slug={c} />
          {catName(cats, c)} <span className="tabular-nums text-subtle">{n}</span>
        </span>
      ))}
  </span>
);

function Pills({ label, items, current, href }: { label: string; items: Ent[]; current: Ent | null; href: (e: Ent) => string }) {
  const shown = items.slice(0, 14);
  if (current && !shown.includes(current)) shown.unshift(current);
  return (
    <nav aria-label={label} className="flex flex-col gap-1.5">
      <span className="text-xs text-subtle">{label}</span>
      <span className="flex flex-wrap gap-1.5">
        {shown.map((e) => (
          <Link key={e.key} href={href(e)} aria-current={e === current ? "true" : undefined} className={chip(e === current)}>
            {e.name}
            <span className="text-xs tabular-nums text-subtle">{e.byNews.size}</span>
          </Link>
        ))}
      </span>
    </nav>
  );
}

// ───────────── 1. Face-à-face : deux organisations, leurs terrains communs et propres ─────────────

export async function FaceAFaceView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { cats, scope, params, base } = p;
  const orgs = actorsOf(d).filter((e) => e.type !== "person");
  if (orgs.length < 2)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Il faut au moins deux organisations citées ${scope} pour un face-à-face. ${WAIT}`)}</Empty>
        <Cover d={d} scope={scope} />
      </div>
    );
  const A = orgs.find((e) => e.slug === params.a) ?? orgs[0];
  const B = orgs.find((e) => e.slug === params.b && e !== A) ?? orgs.find((e) => e !== A)!;
  const both = d.rows.filter((r) => A.byNews.has(r.id) && B.byNews.has(r.id));
  const onlyA = d.rows.filter((r) => A.byNews.has(r.id) && !B.byNews.has(r.id));
  const onlyB = d.rows.filter((r) => B.byNews.has(r.id) && !A.byNews.has(r.id));
  const themes = [...new Set([...A.cats.keys(), ...B.cats.keys()])].sort((x, y) => (B.cats.get(y) ?? 0) + (A.cats.get(y) ?? 0) - (B.cats.get(x) ?? 0) - (A.cats.get(x) ?? 0));
  const max = Math.max(1, ...themes.map((c) => Math.max(A.cats.get(c) ?? 0, B.cats.get(c) ?? 0)));
  const role = (e: Ent, id: number) => e.byNews.get(id)?.raw ?? undefined;
  const Col = ({ head, items, note }: { head: string; items: ViewRow[]; note: (r: ViewRow) => string | undefined }) => (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 font-sans text-sm font-semibold text-fg">
        {head} <span className="font-normal text-subtle">{items.length}</span>
      </h3>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {items.slice(0, 12).map((r) => (
            <NewsLine key={r.id} r={r} base={base} note={note(r)} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-subtle">Aucune.</p>
      )}
    </section>
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Pills label="Premier acteur" items={orgs} current={A} href={(e) => viewHref(base, "face-a-face", { a: e.slug, b: e === B ? A.slug : B.slug })} />
        <Pills label="Second acteur" items={orgs.filter((e) => e !== A)} current={B} href={(e) => viewHref(base, "face-a-face", { a: A.slug, b: e.slug })} />
      </div>
      <p className="m-0 text-sm text-muted">
        {fr(`${A.name} : ${plural(A.byNews.size, "news")}, ${B.name} : ${plural(B.byNews.size, "news")} ${scope}, dont ${plural(both.length, "news")} où les deux apparaissent.`)}
      </p>
      <section className={`${card} flex flex-col gap-3`} aria-label="Thèmes de chacun">
        <h3 className="m-0 font-sans text-sm font-semibold text-fg">Par thème</h3>
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {themes.map((c) => {
            const a = A.cats.get(c) ?? 0;
            const b = B.cats.get(c) ?? 0;
            return (
              <li key={c ?? "-"} className="grid grid-cols-[minmax(0,1fr)_minmax(0,6rem)_minmax(0,1fr)] items-center gap-2 text-xs">
                <span className="flex justify-end">
                  <span className="h-2 rounded-l-full bg-accent" style={{ width: `${(100 * a) / max}%` }} aria-hidden="true" />
                </span>
                <span className="truncate text-center text-muted">
                  {catName(cats, c)}
                  <span className="sr-only">{fr(` : ${A.name} ${a}, ${B.name} ${b}`)}</span>
                </span>
                <span className="flex">
                  <span className="h-2 rounded-r-full bg-sky-400" style={{ width: `${(100 * b) / max}%` }} aria-hidden="true" />
                </span>
              </li>
            );
          })}
        </ul>
        <p className="m-0 flex justify-between text-xs text-subtle">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-accent" aria-hidden="true" /> {A.name}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {B.name} <span className="inline-block size-2 rounded-full bg-sky-400" aria-hidden="true" />
          </span>
        </p>
      </section>
      <div className="grid gap-6 md:grid-cols-3">
        <Col head={`${A.name} seul`} items={onlyA} note={(r) => role(A, r.id)} />
        <Col head="Les deux" items={both} note={(r) => [role(A, r.id), role(B, r.id)].filter(Boolean).join(" / ") || undefined} />
        <Col head={`${B.name} seul`} items={onlyB} note={(r) => role(B, r.id)} />
      </div>
      <Note>{fr("Rôle indiqué à droite de chaque news, tel que relevé par l'IA au tri (« annonce », « rachète »...).")}</Note>
      <Cover d={d} scope={scope} />
    </div>
  );
}

// ───────────── 2. Carnet d'acteurs : qui apparaît dans plusieurs thèmes ─────────────

export async function CarnetView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { cats, scope, params, base } = p;
  const all = actorsOf(d).sort((a, b) => b.cats.size - a.cats.size || b.byNews.size - a.byNews.size);
  if (!all.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun acteur relevé ${scope}.`)}</Empty>
        <Cover d={d} scope={scope} />
      </div>
    );
  const focus = all.find((e) => e.slug === params.a);
  if (focus) {
    const byCat = new Map<string | null, Mention[]>();
    for (const m of focus.byNews.values()) byCat.set(m.r.category, [...(byCat.get(m.r.category) ?? []), m]);
    return (
      <div className="flex flex-col gap-5">
        <p className="m-0 text-sm">
          <Link href={viewHref(base, "acteurs")} className="text-muted hover:text-fg">
            Tout le carnet
          </Link>
        </p>
        <h2 className="m-0 font-serif text-2xl font-bold">{focus.name}</h2>
        <p className="m-0 text-sm text-muted">{fr(`${typeLabel(focus.type)}, ${plural(focus.byNews.size, "news")} dans ${plural(focus.cats.size, "thème")} ${scope}.`)}</p>
        {[...byCat.entries()]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([c, ms]) => (
            <section key={c ?? "-"} className="flex flex-col gap-1">
              <h3 className="m-0 flex items-center gap-2 font-sans text-sm font-semibold text-fg">
                <Dot slug={c} /> {catName(cats, c)}
              </h3>
              <ul className="m-0 flex list-none flex-col p-0">
                {ms.map((m) => (
                  <NewsLine key={m.r.id} r={m.r} base={base} note={m.raw ?? undefined} />
                ))}
              </ul>
            </section>
          ))}
        <Cover d={d} scope={scope} />
      </div>
    );
  }
  const multi = all.filter((e) => e.cats.size >= 2);
  const shown = (multi.length >= 6 ? multi : all).slice(0, 40);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {fr(
          multi.length
            ? `${plural(multi.length, "acteur")} ${s(multi.length, "présent", "présents")} dans au moins deux thèmes ${scope}, sur ${all.length} relevés. Choisis-en un pour voir ses fronts.`
            : `Aucun acteur n'apparaît encore dans deux thèmes ${scope} : voici les plus cités, sur ${all.length} relevés.`,
        )}
      </p>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {shown.map((e) => (
          <li key={e.key}>
            <Link href={viewHref(base, "acteurs", { a: e.slug })} className={`${card} flex h-full flex-col gap-2 transition-colors hover:border-accent/50 motion-reduce:transition-none`}>
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-fg">{e.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-subtle">
                  {plural(e.byNews.size, "news")} · {plural(e.cats.size, "thème")}
                </span>
              </span>
              <Themes e={e} cats={cats} />
              <span className="text-xs text-subtle">
                {typeLabel(e.type)}
                {rolesOf(e).length ? ` · ${rolesOf(e).slice(0, 3).map(([r]) => r).join(", ")}` : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Cover d={d} scope={scope} />
    </div>
  );
}

// ───────────── Repérage par le rôle (mots du rôle relevé par l'IA) ─────────────

const MOVES = /nomm|quitt|rejoin|d[ée]part|d[ée]mission|limog|[ée]vinc|recrut|embauch|succ[eè]d|successeur|rempla[cç]|promu|arriv|\bex-|ancien|nouveau|nouvelle|prend la t[eê]te|licenci|transf[eé]r|d[ée]bauch|renvoy|retrait|retraite/;
const DECIDE =
  /r[ée]gulat|autorit[ée]|tribunal|juge|\bcour\b|commission|gouvernement|minist|parlement|congr[eè]s|s[ée]nat|d[ée]put|l[ée]gislat|pr[ée]sident(?! d)|maire|agence|approuv|autoris|interdi|bloqu|sanction|amende|enqu[êe]t|vot|d[ée]cid|valid|homolog|poursui|plainte|condamn|ordonn|suspend/;
const PUBLIC = /r[ée]gulat|autorit|tribunal|juge|\bcour\b|commission|gouvernement|minist|parlement|congr[eè]s|s[ée]nat|d[ée]put|l[ée]gislat|pr[ée]sident|maire|agence|\b(ftc|fcc|sec|cnil|doj|ue|ce|fbi)\b/;
const POSITION =
  /critiq|plaid|d[ée]fen[ds]|oppos|soutien|soutient|met en garde|alert|avert|tribune|signat|appel|d[ée]nonc|propos|estim|affirm|pr[ée]di|pronost|sceptique|optimiste|pessimiste|lanceur|militant|opinion|\bavis\b|chroniq|essayiste|auteur|interview|entretien|t[ée]moi|porte-parole|d[ée]clar|explique|comment|r[ée]agi|r[ée]pond|conteste|accuse|rassure|plaisante|compare|analyse/;
const BUY = /rach[eè]t|acqu[ié]|acquisition|absorb|fusion|\breprend\b|\bc[eè]de\b|cession|\bvend\b|\bvendeur\b/;
const TARGET = /\bcible\b|rachet[ée]|\bacquis|absorb[ée]|\brepris\b|\bvendu/;
const ALLY = /partenai|allian|alli[ée]|accord|coentreprise|joint|collabor|associ[ée]|investi|actionnaire|contrat|signe/;
const TITLE = /pdg|\bceo\b|pr[ée]sident|fondat|directeu|directrice|ministre|chercheu|professeu|investisseu|membre|conseill|cadre|associ[ée]|\bchef|responsable|\bvp\b|\bcto\b|\bcoo\b|\bcfo\b|s[ée]nat|d[ée]put|\bjuge|analyste|ing[ée]nieu|porte-parole|architecte|administrat|gouverneu|maire|scientifique/;
const ADOPT = /adopt|d[ée]ploi|int[eè]gr|g[ée]n[ée]ralis|client|utilis|bascul|choisi|s['’][ée]quip|migr|pilote|exp[ée]riment|passe [àa]|d[ée]ploy|ach[eè]te/;

type Hit = { e: Ent; m: Mention };
function hits(actors: Ent[], re: RegExp, keep: (e: Ent) => boolean = () => true): Hit[] {
  const out: Hit[] = [];
  for (const e of actors) if (keep(e)) for (const m of e.byNews.values()) if (m.role && re.test(m.role)) out.push({ e, m });
  return out;
}
/** Regroupe des repérages par acteur, les plus actifs d'abord */
function byActor(hs: Hit[]): { e: Ent; ms: Mention[] }[] {
  const m = new Map<Ent, Mention[]>();
  for (const h of hs) m.set(h.e, [...(m.get(h.e) ?? []), h.m]);
  return [...m.entries()].map(([e, ms]) => ({ e, ms: ms.sort((a, b) => t(b.r) - t(a.r)) })).sort((a, b) => b.ms.length - a.ms.length || byImportance(a.ms[0].r, b.ms[0].r));
}

function ActorCards({ groups, base, tag, extra }: { groups: { e: Ent; ms: Mention[] }[]; base: ViewBase; tag?: (e: Ent) => string | null; extra?: (e: Ent) => React.ReactNode }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {groups.slice(0, 40).map(({ e, ms }) => (
        <li key={e.key} className={card}>
          <p className="m-0 flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-fg">{e.name}</span>
            <span className="text-xs text-subtle">
              {typeLabel(e.type)}
              {tag?.(e) ? ` · ${tag(e)}` : ""}
            </span>
          </p>
          {extra?.(e)}
          <ul className="m-0 mt-1 flex list-none flex-col p-0">
            {ms.slice(0, 8).map((m) => (
              <NewsLine key={m.r.id} r={m.r} base={base} note={m.raw ?? undefined} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** Vue simple : les acteurs dont le rôle correspond à un repérage, avec leurs news */
function RoleList({ d, scope, base, groups, intro, none, note, tag, extra }: {
  d: ExtraData; scope: string; base: ViewBase; groups: { e: Ent; ms: Mention[] }[]; intro: string; none: string; note: string;
  tag?: (e: Ent) => string | null; extra?: (e: Ent) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      {groups.length ? <p className="m-0 text-sm text-muted">{fr(intro)}</p> : <Empty>{fr(none)}</Empty>}
      {groups.length > 0 && <ActorCards groups={groups} base={base} tag={tag} extra={extra} />}
      <Note>{fr(note)}</Note>
      <Cover d={d} scope={scope} />
    </div>
  );
}

// ───────────── 3. Chaises musicales : nominations, départs, arrivées ─────────────

export async function ChaisesView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const actors = actorsOf(d);
  const groups = byActor(hits(actors, MOVES, (e) => e.type !== "org"));
  return (
    <RoleList
      d={d} scope={p.scope} base={p.base} groups={groups}
      intro={`${plural(groups.length, "personne")} qui ${s(groups.length, "arrive, part ou change", "arrivent, partent ou changent")} de poste ${p.scope}.`}
      none={`Aucune nomination ni départ relevé ${p.scope}.`}
      note="Repéré par les mots du rôle : nommé, quitte, rejoint, départ, succède, remplace, ancien, nouveau..."
      extra={(e) => {
        const others = rolesOf(e).filter(([r]) => !MOVES.test(r));
        return others.length ? <p className="m-0 mt-1 text-xs text-muted">{fr(`Ailleurs : ${others.map(([r]) => r).join(", ")}`)}</p> : null;
      }}
    />
  );
}

// ───────────── 4. Mandats simultanés : une personne, plusieurs casquettes ─────────────

export async function MandatsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const people = actorsOf(d).filter((e) => e.type === "person");
  type Hat = { label: string; ms: Mention[] };
  const rows = people
    .map((e) => {
      const hats = new Map<string, Hat>();
      for (const m of e.byNews.values()) {
        if (!m.role) continue;
        const aff = affiliation(m.raw);
        // Une casquette = un employeur, ou un titre sans employeur (« président américain ») ; une simple action (« annonce ») n'en est pas une
        if (!aff && !TITLE.test(m.role)) continue;
        const k = aff ? `org:${keyOf(aff.org)}` : `role:${m.role}`;
        const h = hats.get(k) ?? { label: aff ? `${aff.title} · ${aff.org}` : m.role, ms: [] };
        h.ms.push(m);
        hats.set(k, h);
      }
      return { e, hats: [...hats.values()] };
    })
    .filter((x) => x.hats.length >= 2)
    .sort((a, b) => b.hats.length - a.hats.length || b.e.byNews.size - a.e.byNews.size);
  return (
    <div className="flex flex-col gap-5">
      {rows.length ? (
        <p className="m-0 text-sm text-muted">{fr(`${plural(rows.length, "personne")} ${s(rows.length, "présentée", "présentées")} sous plusieurs titres ${p.scope} : mandats cumulés, ou poste qui change d'une news à l'autre.`)}</p>
      ) : (
        <Empty>{fr(`Personne n'apparaît encore avec deux employeurs ou deux titres différents ${p.scope}. Il faut qu'une même personne revienne dans plusieurs news.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {rows.slice(0, 30).map(({ e, hats }) => (
          <li key={e.key} className={card}>
            <p className="m-0 font-semibold text-fg">
              {e.name} <span className="text-xs font-normal text-subtle">{plural(hats.length, "casquette")}</span>
            </p>
            <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
              {hats.map((h) => (
                <li key={h.label} className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-body">{h.label}</span>
                  <ul className="m-0 flex list-none flex-col p-0 pl-3">
                    {h.ms.slice(0, 4).map((m) => (
                      <NewsLine key={m.r.id} r={m.r} base={p.base} />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Note>{fr("Titres tels que l'IA les a notés pour chaque news ; deux formulations du même poste peuvent apparaître séparément.")}</Note>
      <Cover d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── 5. Qui décide : régulateurs, juges, gouvernements, et ceux qui tranchent ─────────────

export async function QuiDecideView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const groups = byActor(hits(actorsOf(d), DECIDE));
  const pub = (e: Ent) => PUBLIC.test(plain(e.name)) || [...e.byNews.values()].some((m) => m.role && PUBLIC.test(plain(m.role)));
  const sorted = [...groups].sort((a, b) => Number(pub(b.e)) - Number(pub(a.e)) || b.ms.length - a.ms.length);
  return (
    <RoleList
      d={d} scope={p.scope} base={p.base} groups={sorted}
      intro={`${plural(groups.length, "acteur")} qui ${s(groups.length, "tranche", "tranchent")} ${p.scope} : autorise, interdit, enquête, sanctionne ou vote. Les pouvoirs publics d'abord.`}
      none={`Aucun décideur relevé ${p.scope} : ni régulateur, ni juge, ni gouvernement dans les news déjà triées.`}
      note="Repéré par le rôle (régulateur, tribunal, gouvernement, autorise, interdit, enquête, amende...) et, pour « pouvoir public », par le nom."
      tag={(e) => (pub(e) ? "pouvoir public" : null)}
    />
  );
}

// ───────────── 6. Positions signées : qui prend position, en son nom ─────────────

export async function PositionsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const groups = byActor(hits(actorsOf(d), POSITION, (e) => e.type !== "org"));
  return (
    <RoleList
      d={d} scope={p.scope} base={p.base} groups={groups}
      intro={`${plural(groups.length, "personne")} qui ${s(groups.length, "prend", "prennent")} position en ${s(groups.length, "son", "leur")} nom ${p.scope} : tribune, critique, mise en garde, prédiction, réaction.`}
      none={`Aucune prise de position signée ${p.scope} dans les news déjà triées.`}
      note="Repéré par le rôle de la personne (auteur, critique, met en garde, porte-parole, plaide...). Le titre de la news résume ce qu'elle dit."
    />
  );
}

// ───────────── 7. Intérêts déclarés : qui parle, et pour qui il travaille ─────────────

export async function InteretsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  type Row = { e: Ent; m: Mention; title: string; org: string; inNews: boolean };
  const out: Row[] = [];
  for (const e of actorsOf(d)) {
    if (e.type === "org") continue;
    for (const m of e.byNews.values()) {
      const aff = affiliation(m.raw);
      if (!aff) continue;
      const k = keyOf(aff.org);
      const inNews = (d.byId.get(m.r.id)?.actors ?? []).some((a) => a.key !== e.key && (a.key === k || a.key.startsWith(`${k} `) || k.startsWith(`${a.key} `)));
      out.push({ e, m, title: aff.title, org: aff.org, inNews });
    }
  }
  out.sort((a, b) => Number(b.inNews) - Number(a.inNews) || byImportance(a.m.r, b.m.r));
  const flagged = out.filter((x) => x.inNews).length;
  return (
    <div className="flex flex-col gap-5">
      {out.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`${plural(out.length, "prise")} de parole ${p.scope} par quelqu'un dont l'employeur est connu${flagged ? `, dont ${flagged} où cet employeur est lui-même dans la news` : ""}.`)}
        </p>
      ) : (
        <Empty>{fr(`Aucune personne rattachée à un employeur ${p.scope} dans les news déjà triées.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {out.slice(0, 50).map((x) => (
          <li key={`${x.m.r.id}-${x.e.key}`} className={card}>
            <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-semibold text-fg">{x.e.name}</span>
              <span className="text-muted">
                {x.title} · {x.org}
              </span>
              {x.inNews && <span className="rounded-full border border-amber-400/40 px-2 text-xs text-amber-200">son employeur est concerné</span>}
            </p>
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              <NewsLine r={x.m.r} base={p.base} />
            </ul>
          </li>
        ))}
      </ul>
      <Note>{fr("Employeur lu dans le rôle noté par l'IA (« PDG d'OpenAI », « chercheur chez Meta »). Ce n'est pas une déclaration d'intérêts officielle : seulement le lien affiché par la news.")}</Note>
      <Cover d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── 8. Organigramme : les personnes rangées sous leur organisation ─────────────

export async function OrganigrammeView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const actors = actorsOf(d);
  const orgName = new Map(actors.filter((e) => e.type !== "person").map((e) => [e.key, e]));
  type Member = { e: Ent; titles: Set<string>; news: Set<number> };
  const orgs = new Map<string, { name: string; org: Ent | null; members: Map<string, Member> }>();
  for (const e of actors) {
    if (e.type === "org") continue;
    for (const m of e.byNews.values()) {
      const aff = affiliation(m.raw);
      if (!aff) continue;
      const k = keyOf(aff.org);
      const o = orgs.get(k) ?? { name: orgName.get(k)?.name ?? aff.org, org: orgName.get(k) ?? null, members: new Map() };
      const mem = o.members.get(e.key) ?? { e, titles: new Set(), news: new Set() };
      mem.titles.add(aff.title);
      mem.news.add(m.r.id);
      o.members.set(e.key, mem);
      orgs.set(k, o);
    }
  }
  const sorted = [...orgs.values()].sort((a, b) => b.members.size - a.members.size || (b.org?.byNews.size ?? 0) - (a.org?.byNews.size ?? 0));
  return (
    <div className="flex flex-col gap-5">
      {sorted.length ? (
        <p className="m-0 text-sm text-muted">{fr(`Qui travaille pour qui ${p.scope} : ${plural(sorted.length, "organisation")}, avec les personnes citées en leur nom.`)}</p>
      ) : (
        <Empty>{fr(`Aucune personne rattachée à une organisation ${p.scope} dans les news déjà triées.`)}</Empty>
      )}
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {sorted.slice(0, 40).map((o) => (
          <li key={o.name} className={card}>
            <p className="m-0 flex items-baseline justify-between gap-2">
              {o.org ? (
                <Link href={viewHref(p.base, "acteurs", { a: o.org.slug })} className="font-semibold text-fg hover:text-accent-fg">
                  {o.name}
                </Link>
              ) : (
                <span className="font-semibold text-fg">{o.name}</span>
              )}
              <span className="shrink-0 text-xs text-subtle">{o.org ? plural(o.org.byNews.size, "news") : "pas citée seule"}</span>
            </p>
            <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 border-l border-line-strong p-0 pl-3">
              {[...o.members.values()].map((m) => (
                <li key={m.e.key} className="text-sm">
                  <Link href={viewHref(p.base, "acteurs", { a: m.e.slug })} className="text-body hover:text-fg">
                    {m.e.name}
                  </Link>
                  <span className="text-muted"> · {[...m.titles].join(", ")}</span>
                  <span className="text-xs text-subtle"> · {plural(m.news.size, "news")}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Note>{fr("Rattachement lu dans le rôle de chaque personne (« PDG de Tesla », « COO de CloudBolt ») : seulement ce que les news disent, pas un organigramme complet.")}</Note>
      <Cover d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── 9. Rachats et alliances : les opérations entre acteurs ─────────────

export async function RachatsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  type Deal = { r: ViewRow; kind: "rachat" | "alliance"; buyers: Actor[]; targets: Actor[]; partners: Actor[] };
  const deals: Deal[] = [];
  for (const r of d.rows) {
    const ex = d.byId.get(r.id)!;
    const roles = ex.actors.filter((a) => a.role);
    const targets = roles.filter((a) => TARGET.test(a.role!));
    const buyers = roles.filter((a) => !targets.includes(a) && BUY.test(a.role!));
    const partners = roles.filter((a) => !targets.includes(a) && !buyers.includes(a) && ALLY.test(a.role!));
    const rachat = buyers.length > 0 || targets.length > 0 || ex.nature === "rachat";
    if (!rachat && !partners.length) continue;
    deals.push({ r, kind: rachat ? "rachat" : "alliance", buyers, targets, partners });
  }
  deals.sort((a, b) => Number(b.kind === "rachat") - Number(a.kind === "rachat") || byImportance(a.r, b.r));
  const busy = new Map<string, { name: string; n: number }>();
  for (const x of deals) for (const a of [...x.buyers, ...x.partners]) busy.set(a.key, { name: a.name, n: (busy.get(a.key)?.n ?? 0) + 1 });
  const top = [...busy.values()].filter((b) => b.n >= 2).sort((a, b) => b.n - a.n);
  const Who = ({ as }: { as: Actor[] }) => <>{as.map((a, i) => <span key={a.key}>{i ? ", " : ""}<span className="font-semibold text-fg">{a.name}</span> <span className="text-xs text-subtle">({a.raw})</span></span>)}</>;
  return (
    <div className="flex flex-col gap-5">
      {deals.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`${plural(deals.filter((x) => x.kind === "rachat").length, "rachat")} et ${plural(deals.filter((x) => x.kind === "alliance").length, "alliance")} ${p.scope}.`)}
          {top.length ? fr(` Les plus actifs : ${top.slice(0, 5).map((b) => `${b.name} (${b.n})`).join(", ")}.`) : ""}
        </p>
      ) : (
        <Empty>{fr(`Aucun rachat ni alliance relevé ${p.scope} dans les news déjà triées.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {deals.slice(0, 40).map((x) => (
          <li key={x.r.id} className={card}>
            <p className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">{x.kind === "rachat" ? "Rachat" : "Alliance"}</p>
            <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {x.buyers.length > 0 && <Who as={x.buyers} />}
              {x.buyers.length > 0 && x.targets.length > 0 && <IconNext className="text-subtle" aria-hidden="true" />}
              {x.targets.length > 0 && <Who as={x.targets} />}
              {x.partners.length > 0 && (
                <>
                  {(x.buyers.length > 0 || x.targets.length > 0) && <span className="text-subtle">avec</span>}
                  <Who as={x.partners} />
                </>
              )}
            </p>
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              <NewsLine r={x.r} base={p.base} />
            </ul>
          </li>
        ))}
      </ul>
      <Note>{fr("Repéré par le rôle des acteurs (rachète, cible, partenaire, accord, investit...) et par la nature de l'opération quand un montant est relevé.")}</Note>
      <Cover d={d} scope={p.scope} />
    </div>
  );
}

// ───────────── 10. Adoption par vagues : qui s'y met, jour après jour ─────────────

export async function VaguesView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const hs = hits(actorsOf(d), ADOPT).sort((a, b) => t(a.m.r) - t(b.m.r));
  const markets = d.rows.flatMap((r) => (d.byId.get(r.id)?.places ?? []).filter((x) => x.how === "marche").map((x) => ({ r, x })));
  const days = new Map<string, { adopt: Hit[]; markets: { r: ViewRow; x: Place }[] }>();
  const dayAt = (k: string) => days.get(k) ?? days.set(k, { adopt: [], markets: [] }).get(k)!;
  for (const h of hs) dayAt(dayOf(t(h.m.r))).adopt.push(h);
  for (const m of markets) dayAt(dayOf(t(m.r))).markets.push(m);
  const list = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <div className="flex flex-col gap-5">
      {list.length ? (
        <p className="m-0 text-sm text-muted">{fr(`Qui adopte, déploie ou ouvre un marché ${p.scope}, dans l'ordre : ${plural(hs.length, "adoption")}, ${plural(markets.length, "marché")} ${s(markets.length, "visé", "visés")}.`)}</p>
      ) : (
        <Empty>{fr(`Aucune adoption ni ouverture de marché relevée ${p.scope} dans les news déjà triées.`)}</Empty>
      )}
      <ol className="m-0 flex list-none flex-col gap-5 border-l border-line-strong p-0 pl-4">
        {list.map(([day, v], i) => (
          <li key={day} className="flex flex-col gap-2">
            <h3 className="m-0 font-sans text-sm font-semibold text-fg">
              {fr(`Vague ${i + 1} : ${dayLabel(day)}`)} <span className="font-normal text-subtle">{plural(v.adopt.length + v.markets.length, "mouvement")}</span>
            </h3>
            {v.adopt.length > 0 && (
              <ul className="m-0 flex list-none flex-col p-0">
                {v.adopt.map((h) => (
                  <NewsLine key={`${h.m.r.id}-${h.e.key}`} r={h.m.r} base={p.base} note={`${h.e.name} · ${h.m.raw}`} />
                ))}
              </ul>
            )}
            {v.markets.length > 0 && (
              <p className="m-0 text-xs text-muted">
                {fr(`Marchés visés : ${[...new Set(v.markets.map((m) => m.x.name))].join(", ")}`)}
              </p>
            )}
          </li>
        ))}
      </ol>
      <Note>{fr("Adoption repérée par le rôle (adopte, déploie, intègre, client, choisit...) ; marché visé : lieu noté « marché » par l'IA. Une vague = un jour, heure de Dubaï.")}</Note>
      <Cover d={d} scope={p.scope} />
    </div>
  );
}
