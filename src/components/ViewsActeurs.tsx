/**
 * Vues du groupe C, paquet 1a (2026-11-29) : les acteurs relevés par l'IA à chaque tri (clusters.ai_extra.actors).
 * Format validé par collector/ai/fields.ts et la migration 0040 : jusqu'à 5 { name, type: org|person, role }.
 * Seules les actualités triées depuis le 29/11 vers 03:00 UTC ont ces champs : chaque vue le dit quand ils manquent.
 * On ne lit ai_extra que pour les actualités de la période (par paquets d'identifiants), jamais toute la table.
 * Les données sont normalisées une fois au chargement : tableau absent ou mal formé → [], entrée invalide écartée.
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
export const fr = (s: string) => s.replace(/ ([:;?!%»])/g, " $1").replace(/« /g, "« ");
export const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !/[sxz]$/.test(w) ? (/[ae]u$/.test(w) ? "x" : "s") : ""}`;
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
/** Dit qu'une liste est plafonnée : « Affichage limité à 12 sur 30. » */
export const More = ({ n, total }: { n: number; total: number }) => (total > n ? <Note>{fr(`Affichage limité à ${n} sur ${total}.`)}</Note> : null);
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

/** Repérage par mots entiers ; « mot* » accepte une terminaison (« autoris* » : autorise, autorisé…) */
export const words = (list: string, flags = "") =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${list
      .split("|")
      .map((w) => w.trim().replace(/\*$/, "\\p{L}*"))
      .join("|")})(?![\\p{L}\\p{N}])`,
    `u${flags}`,
  );

/** Suffixes de société, retirés seulement en fin de nom d'organisation (« OpenAI Inc » = « OpenAI », mais « Groupe Atlas » reste) */
const SUFFIX = /(?:\s(?:inc|incorporated|ltd|limited|llc|corp|corporation|co|company|sa|sas|gmbh|plc|ag|group|groupe|holding|holdings))+$/;
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Nom comparable : minuscules, sans accents ni ponctuation ; company retire les suffixes de société terminaux */
export function keyOf(name: string, company = false): string {
  const k = plain(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const c = company ? k.replace(SUFFIX, "").trim() : k;
  return c || k || plain(name).trim();
}
/** Identifiant d'URL (a, b : [a-z0-9-], 32 caractères au plus) ; un nom sans lettre latine reçoit une empreinte */
export function slugOf(key: string): string {
  const s = key.replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 32).replace(/-+$/, "");
  if (s) return s;
  let h = 7;
  for (const c of key) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return `n${h.toString(36)}`;
}
/** Identifiants d'URL uniques dans la liste (déjà triée) : deux clés au même début reçoivent -2, -3… */
export function uniqueSlugs<T extends { key: string; slug: string }>(xs: T[]): T[] {
  const used = new Set<string>();
  for (const x of xs) {
    const base = slugOf(x.key);
    let slug = base;
    for (let i = 2; used.has(slug); i++) slug = `${base.slice(0, 31 - String(i).length).replace(/-+$/, "")}-${i}`;
    used.add(slug);
    x.slug = slug;
  }
  return xs;
}
const most = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
export const bump = <K,>(m: Map<K, number>, k: K, n = 1) => m.set(k, (m.get(k) ?? 0) + n);

export type ActorType = "org" | "person" | null;
/** role : rôle en minuscules (apostrophe droite) pour le repérage ; raw : rôle tel que noté */
export type Actor = { name: string; key: string; type: ActorType; role: string | null; raw: string | null };
export type PlaceKind = "pays" | "ville" | "region" | null;
export type PlaceHow = "siege" | "concerne" | "marche" | null;
export type Place = { name: string; key: string; kind: PlaceKind; how: PlaceHow };
/** has : champ présent (tableau, même vide) dans ai_extra, à distinguer d'un champ absent */
export type Extra = { actors: Actor[]; places: Place[]; nature: string | null; has: { actors: boolean; places: boolean } };
export type Field = "actors" | "places";
export type ExtraData = {
  /** Actualités dont ai_extra porte au moins actors ou places */
  byId: Map<number, Extra>;
  /** Ces mêmes actualités, dans l'ordre de lecture */
  rows: ViewRow[];
  read: number;
  total: number;
  error: boolean;
};

/** Marge avant la mise en route (29/11 vers 03:00 UTC) : les actualités plus récentes sont lues en premier */
const EXTRA_SINCE = Date.parse("2026-11-28T21:00:00Z");
const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x)) : []);

/** Acteurs et lieux des actualités de la période (900 au plus), lus par paquets d'identifiants */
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
      const has = { actors: Array.isArray(x.actors), places: Array.isArray(x.places) };
      if (typeof x.id !== "number" || (!has.actors && !has.places)) continue;
      const actors: Actor[] = [];
      const seen = new Set<string>();
      for (const a of list(x.actors)) {
        const name = str(a.name);
        if (!name) continue;
        const type = a.type === "org" || a.type === "person" ? a.type : null;
        const key = keyOf(name, type !== "person");
        if (seen.has(key)) continue;
        seen.add(key);
        const raw = str(a.role, 80);
        actors.push({ name, key, type, role: raw?.toLowerCase().replace(/’/g, "'") ?? null, raw });
      }
      const places: Place[] = [];
      for (const p of list(x.places)) {
        const name = str(p.name);
        if (!name) continue;
        const kind = p.kind === "pays" || p.kind === "ville" || p.kind === "region" ? p.kind : null;
        const how = p.how === "siege" || p.how === "concerne" || p.how === "marche" ? p.how : null;
        places.push({ name, key: keyOf(name), kind, how });
      }
      out.byId.set(x.id, { actors, places, nature: str(x.nature, 20), has });
    }
  }
  out.rows = picked.filter((r) => out.byId.has(r.id));
  out.error = false;
  return out;
}

/** Nombre d'actualités dont le champ est présent (tous champs si field est absent) */
const filled = (d: ExtraData, field?: Field) => (field ? [...d.byId.values()].filter((x) => x.has[field]).length : d.byId.size);
const LABEL: Record<Field | "all", string> = { actors: "Acteurs", places: "Lieux", all: "Acteurs et lieux" };
/** Ce que la lecture a couvert : toutes les actualités, ou seulement une partie */
const examined = (d: ExtraData, scope: string) =>
  d.read < d.total ? `${plural(d.read, "actualité")} ${s(d.read, "examinée", "examinées")} sur ${d.total} ${scope}` : `${plural(d.total, "actualité")} ${scope}`;

export const WAIT = "Ces informations se remplissent à chaque tri depuis le 29/11 ; reviens dans quelques heures.";
/** État vide honnête : aucune actualité examinée n'a encore ces champs */
export const Waiting = ({ d, scope, field }: { d: ExtraData; scope: string; field?: Field }) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">
    <IconEmpty size={22} />
    <p className="m-0">{fr(WAIT)}</p>
    <p className="m-0 text-xs text-subtle">
      {fr(d.total ? `${LABEL[field ?? "all"]} pas encore relevés : 0 sur ${examined(d, scope)}.` : `Aucune actualité ${scope}.`)}
    </p>
  </div>
);
/** Combien d'actualités examinées ont déjà leurs champs */
export const Cover = ({ d, scope, field }: { d: ExtraData; scope: string; field?: Field }) => (
  <Note>
    {fr(
      `${LABEL[field ?? "all"]} relevés pour ${filled(d, field)} sur ${examined(d, scope)} : seules les actualités triées depuis le 29/11 au matin les ont.${
        d.read < d.total ? ` Lecture limitée à ${d.read} : celles triées depuis le 29/11 d'abord, puis les plus importantes.` : ""
      }`,
    )}
  </Note>
);
/** Chargement commun : erreur, attente ou données */
export async function load(p: ViewProps, field: Field = "actors"): Promise<{ d: ExtraData; early: React.ReactNode | null }> {
  const d = await extraData(p.supabase, p.rows);
  if (d.error) return { d, early: <Failed /> };
  if (!filled(d, field)) return { d, early: <Waiting d={d} scope={p.scope} field={field} /> };
  return { d, early: null };
}

/** Un acteur et toutes ses apparitions dans la période */
export type Mention = { r: ViewRow; role: string | null; raw: string | null; name: string };
/** cats : actualités par thème (les actualités sans thème n'y sont pas comptées, elles restent dans byNews) */
export type Ent = { key: string; slug: string; name: string; type: ActorType; byNews: Map<number, Mention>; cats: Map<string, number> };
export function actorsOf(d: ExtraData): Ent[] {
  const by = new Map<string, Ent & { names: Map<string, number>; types: Map<string, number> }>();
  for (const r of d.rows) {
    for (const a of d.byId.get(r.id)?.actors ?? []) {
      const e = by.get(a.key) ?? { key: a.key, slug: "", name: a.name, type: null, byNews: new Map(), cats: new Map(), names: new Map(), types: new Map() };
      bump(e.names, a.name);
      if (a.type) bump(e.types, a.type);
      if (!e.byNews.has(r.id)) {
        e.byNews.set(r.id, { r, role: a.role, raw: a.raw, name: a.name });
        if (r.category) bump(e.cats, r.category);
      }
      by.set(a.key, e);
    }
  }
  return uniqueSlugs(
    [...by.values()]
      .map(({ names, types, ...e }) => ({ ...e, name: most(names) ?? e.name, type: (most(types) as ActorType) ?? null }))
      .sort((a, b) => b.byNews.size - a.byNews.size || a.name.localeCompare(b.name, "fr") || a.key.localeCompare(b.key)),
  );
}
const typeLabel = (x: ActorType) => (x === "person" ? "personne" : x === "org" ? "organisation" : "type non précisé");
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
        <span key={c} className="inline-flex items-center gap-1.5">
          <Dot slug={c} />
          {catName(cats, c)} <span className="tabular-nums text-subtle">{n}</span>
        </span>
      ))}
  </span>
);

type Pickable = { key: string; slug: string; name: string; byNews: { size: number } };
/** Sélecteur : les plus cités en pastilles, tous les autres accessibles dans un volet */
export function Pills<T extends Pickable>({ label, items, current, href, max = 14 }: { label: string; items: T[]; current: T | null; href: (e: T) => string; max?: number }) {
  const shown = items.slice(0, max);
  if (current && !shown.includes(current)) shown.unshift(current);
  const rest = items.filter((e) => !shown.includes(e));
  const pill = (e: T) => (
    <Link key={e.key} href={href(e)} aria-current={e === current ? "true" : undefined} className={chip(e === current)}>
      {e.name}
      <span className="text-xs tabular-nums text-subtle">{e.byNews.size}</span>
    </Link>
  );
  return (
    <nav aria-label={label} className="flex flex-col gap-1.5">
      <span className="text-xs text-subtle">{label}</span>
      <span className="flex flex-wrap gap-1.5">{shown.map(pill)}</span>
      {rest.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-fg">{fr(`Voir les ${rest.length} autres`)}</summary>
          <span className="mt-1.5 flex flex-wrap gap-1.5">{rest.map(pill)}</span>
        </details>
      )}
    </nav>
  );
}

// ───────────── 1. Face-à-face : deux organisations, leurs terrains communs et propres ─────────────

export async function FaceAFaceView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { cats, scope, params, base } = p;
  const orgs = actorsOf(d).filter((e) => e.type === "org");
  if (orgs.length < 2)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Il faut au moins deux organisations citées ${scope} pour un face-à-face. ${WAIT}`)}</Empty>
        <Cover d={d} scope={scope} field="actors" />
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
      <More n={12} total={items.length} />
    </section>
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Pills label="Première organisation" items={orgs} current={A} href={(e) => viewHref(base, "face-a-face", { a: e.slug, b: e === B ? A.slug : B.slug })} />
        <Pills label="Seconde organisation" items={orgs.filter((e) => e !== A)} current={B} href={(e) => viewHref(base, "face-a-face", { a: A.slug, b: e.slug })} />
      </div>
      <p className="m-0 text-sm text-muted">
        {fr(`${A.name} : ${plural(A.byNews.size, "actualité")}, ${B.name} : ${plural(B.byNews.size, "actualité")} ${scope}, dont ${plural(both.length, "actualité")} où les deux apparaissent.`)}
      </p>
      {themes.length > 0 && (
        <section className={`${card} flex flex-col gap-3`} aria-label="Thèmes de chacun">
          <h3 className="m-0 font-sans text-sm font-semibold text-fg">Par thème</h3>
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {themes.map((c) => {
              const a = A.cats.get(c) ?? 0;
              const b = B.cats.get(c) ?? 0;
              return (
                <li key={c} className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)_minmax(0,1fr)] items-center gap-2 text-xs">
                  <span className="flex items-center justify-end gap-1.5">
                    <span className="tabular-nums text-subtle" aria-hidden="true">{a}</span>
                    <span className="h-2 rounded-l-full bg-accent" style={{ width: `${(100 * a) / max}%` }} aria-hidden="true" />
                  </span>
                  <span className="break-words text-center text-muted">
                    {catName(cats, c)}
                    <span className="sr-only">{fr(` : ${A.name} ${a}, ${B.name} ${b}`)}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 rounded-r-full bg-sky-400" style={{ width: `${(100 * b) / max}%` }} aria-hidden="true" />
                    <span className="tabular-nums text-subtle" aria-hidden="true">{b}</span>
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
      )}
      <div className="grid gap-6 md:grid-cols-3">
        <Col head={`${A.name} sans ${B.name}`} items={onlyA} note={(r) => role(A, r.id)} />
        <Col head="Les deux" items={both} note={(r) => [role(A, r.id), role(B, r.id)].filter(Boolean).join(" / ") || undefined} />
        <Col head={`${B.name} sans ${A.name}`} items={onlyB} note={(r) => role(B, r.id)} />
      </div>
      <Note>{fr("Rôle indiqué à droite de chaque actualité, tel que relevé par l'IA au tri (« annonce », « rachète »...). Seuls les acteurs notés comme organisations sont proposés.")}</Note>
      <Cover d={d} scope={scope} field="actors" />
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
        <Cover d={d} scope={scope} field="actors" />
      </div>
    );
  const focus = all.find((e) => e.slug === params.a);
  if (focus) {
    const byCat = new Map<string | null, Mention[]>();
    for (const m of focus.byNews.values()) byCat.set(m.r.category, [...(byCat.get(m.r.category) ?? []), m]);
    const none = byCat.get(null)?.length ?? 0;
    return (
      <div className="flex flex-col gap-5">
        <p className="m-0 text-sm">
          <Link href={viewHref(base, "acteurs")} className="text-muted hover:text-fg">
            Tout le carnet
          </Link>
        </p>
        <h2 className="m-0 font-serif text-2xl font-bold">{focus.name}</h2>
        <p className="m-0 text-sm text-muted">
          {fr(`${typeLabel(focus.type)}, ${plural(focus.byNews.size, "actualité")} dans ${plural(focus.cats.size, "thème")} ${scope}${none ? `, dont ${none} sans thème` : ""}.`)}
        </p>
        {[...byCat.entries()]
          .sort((a, b) => Number(a[0] === null) - Number(b[0] === null) || b[1].length - a[1].length)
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
        <Cover d={d} scope={scope} field="actors" />
      </div>
    );
  }
  const multi = all.filter((e) => e.cats.size >= 2);
  const pool = multi.length >= 6 ? multi : all;
  const shown = pool.slice(0, 40);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {fr(
          multi.length
            ? `${plural(multi.length, "acteur")} ${s(multi.length, "présent", "présents")} dans au moins deux thèmes ${scope}, parmi les ${plural(all.length, "acteur")} ${s(all.length, "recensé", "recensés")}. Choisis-en un pour voir ses mentions par thème.`
            : `Aucun acteur n'apparaît encore dans deux thèmes ${scope} : voici les plus cités, parmi les ${plural(all.length, "acteur")} ${s(all.length, "recensé", "recensés")}.`,
        )}
      </p>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {shown.map((e) => (
          <li key={e.key}>
            <Link href={viewHref(base, "acteurs", { a: e.slug })} className={`${card} flex h-full flex-col gap-2 transition-colors hover:border-accent/50 motion-reduce:transition-none`}>
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-fg">{e.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-subtle">
                  {plural(e.byNews.size, "actualité")} · {plural(e.cats.size, "thème")}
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
      <More n={shown.length} total={pool.length} />
      <Cover d={d} scope={scope} field="actors" />
    </div>
  );
}

// ───────────── Repérage par le rôle (mots entiers du rôle relevé par l'IA) ─────────────

/** Changement de poste : il faut une formulation de transition, pas un simple « ancien » ou « nouveau » */
const MOVES = words(
  "nommé|nommée|nommés|nommées|nomination|quitte|quittent|a quitté|rejoint|rejoignent|recrute|recruté|recrutée|recrutés|embauché|embauchée|débauché|débauchée|démissionne|démissionnent|démissionnaire|démission|limogé|limogée|évincé|évincée|licencié|licenciée|succède|succèdent|successeur|successeure|remplace|remplacé|remplacée|promu|promue|prend la tête|prendra la tête|départ|sur le départ|arrive chez|prend sa retraite|part à la retraite|nouveau pdg|nouvelle pdg|nouveau ceo|nouvelle ceo|nouveau directeur|nouvelle directrice|nouveau président|nouvelle présidente|nouveau patron|nouvelle patronne|nouveau dirigeant|nouvelle dirigeante",
);
const DECIDE = words(
  "régulat*|autorité|autorités|tribunal|tribunaux|juge|juges|cour|commission|gouvernement*|ministre|ministres|ministère|parlement*|congrès|sénat|sénateur|sénatrice|député*|législat*|maire|agence|chef de l'état|chef d'état|président de la république|approuv*|autoris*|interdi*|bloque|bloquent|bloqué*|sanction*|amende*|inflige*|enquêt*|vote|votent|voté*|décid*|valide|valident|validé*|homolog*|poursui*|plainte|condamn*|ordonn*|suspend*|statue*|tranche|tranchent",
);
/** Institution publique identifiable, dans le nom ou le rôle des mentions de la vue */
const PUBLIC = words(
  "régulateur|régulatrice|autorité|autorités|tribunal|tribunaux|juge|juges|cour suprême|cour d'appel|cour de justice|cour fédérale|gouvernement*|ministre|ministres|ministère|parlement*|congrès|sénat|sénateur|sénatrice|député*|législateur*|maire|commission européenne|commission fédérale|agence fédérale|agence nationale|agence gouvernementale|union européenne|président de la république|chef de l'état|chef d'état",
);
const PUBLIC_ACRONYM = words("FTC|FCC|SEC|CNIL|DOJ|FBI|UE|NHTSA|ARCOM|OFCOM|CMA");
const POSITION = words(
  "critique*|plaide*|défend*|s'oppose*|opposé|opposée|opposant*|soutien|soutient|soutiennent|met en garde|mettent en garde|alerte*|avertit|avertissent|tribune|signataire*|appelle*|dénonce*|propose*|estime*|affirme*|prédit|prédisent|pronostique*|sceptique*|optimiste*|pessimiste*|lanceur d'alerte|lanceuse d'alerte|militant*|chroniqueu*|essayiste|auteur*|autrice|interviewé*|témoign*|témoin|porte-parole|déclare*|explique*|commente*|réagit|réagissent|répond*|conteste*|accuse*|rassure*|analyse*",
);
/** Rachats : acheteur, cible et vendeur sont distingués ; un rôle qui ne décrit que l'opération laisse le sens indéterminé */
const BUYER = words("rachète|rachètent|racheteur|racheteuse|acquiert|acquièrent|acquéreur|acquéreuse|absorbe|absorbent|reprend|reprennent");
const TARGET = words("cible|ciblée|racheté|rachetée|rachetés|rachetées|acquis|acquise|acquises|absorbé|absorbée|repris|reprise par|vendu|vendue|vendus|vendues|cédé|cédée|cédés|cédées");
const SELLER = words("vend|vendent|vendeur|vendeuse|cède|cèdent|cédant|cédante|cession");
const DEAL = words("rachat|acquisition|fusion|fusionne|fusionnent");
/** Alliance : il faut un indice relationnel explicite */
const ALLY = words(
  "partenaire|partenaires|partenariat*|alliance*|allié|alliée|alliés|alliées|s'allie|s'allient|coentreprise|co-entreprise|joint-venture|s'associe à|s'associe avec|s'associent|accord avec|signe un accord|signent un accord|accord de partenariat|accord de collaboration|collabore avec|collaborent avec|collaboration avec",
);
const TITLE = words(
  "pdg|ceo|président|présidente|fondateur|fondatrice|cofondateur|cofondatrice|directeur|directrice|ministre|chercheur|chercheuse|professeur|professeure|investisseur|investisseuse|membre|conseiller|conseillère|cadre|associé|associée|chef|cheffe|responsable|vp|cto|coo|cfo|sénateur|sénatrice|député*|juge|analyste|ingénieur|ingénieure|porte-parole|architecte|administrateur|administratrice|gouverneur|gouverneure|maire|scientifique",
);
/** Début d'usage, à distinguer d'un usage simplement signalé (client, utilisateur) */
const START = words("adopte*|adopté*|déploie*|déploy*|intègre|intègrent|intégré*|généralise*|bascule*|choisit|choisissent|a choisi|s'équipe*|migre|migrent|migré*|passe à|passent à|teste|testent|expérimente*");
const USE = words("client|cliente|clients|clientes|utilise|utilisent|utilisateur*|utilisatrice*|s'appuie sur|recourt à");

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

function ActorCards({ groups, base, tag, extra }: { groups: { e: Ent; ms: Mention[] }[]; base: ViewBase; tag?: (e: Ent, ms: Mention[]) => string | null; extra?: (e: Ent) => React.ReactNode }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {groups.slice(0, 40).map(({ e, ms }) => {
        const label = tag?.(e, ms);
        return (
          <li key={e.key} className={card}>
            <p className="m-0 flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-fg">{e.name}</span>
              <span className="text-xs text-subtle">
                {typeLabel(e.type)}
                {label ? ` · ${label}` : ""}
              </span>
            </p>
            {extra?.(e)}
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              {ms.slice(0, 8).map((m) => (
                <NewsLine key={m.r.id} r={m.r} base={base} note={m.raw ?? undefined} />
              ))}
            </ul>
            <More n={8} total={ms.length} />
          </li>
        );
      })}
    </ul>
  );
}

/** Vue simple : les acteurs dont le rôle correspond à un repérage, avec leurs actualités */
function RoleList({ d, scope, base, groups, intro, none, note, tag, extra }: {
  d: ExtraData; scope: string; base: ViewBase; groups: { e: Ent; ms: Mention[] }[]; intro: string; none: string; note: string;
  tag?: (e: Ent, ms: Mention[]) => string | null; extra?: (e: Ent) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      {groups.length ? <p className="m-0 text-sm text-muted">{fr(intro)}</p> : <Empty>{fr(none)}</Empty>}
      {groups.length > 0 && <ActorCards groups={groups} base={base} tag={tag} extra={extra} />}
      <More n={40} total={groups.length} />
      <Note>{fr(note)}</Note>
      <Cover d={d} scope={scope} field="actors" />
    </div>
  );
}

// ───────────── 3. Chaises musicales : nominations, départs, arrivées ─────────────

export async function ChaisesView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const groups = byActor(hits(actorsOf(d), MOVES, (e) => e.type === "person"));
  return (
    <RoleList
      d={d} scope={p.scope} base={p.base} groups={groups}
      intro={`${plural(groups.length, "personne")} dont le rôle décrit une arrivée, un départ ou un changement de poste ${p.scope}.`}
      none={`Aucune nomination ni départ relevé ${p.scope}.`}
      note="Repéré par une formulation de changement dans le rôle : nommé, quitte, rejoint, démissionne, succède, remplace, nouveau PDG..."
      extra={(e) => {
        const others = rolesOf(e).filter(([r]) => !MOVES.test(r));
        return others.length ? <p className="m-0 mt-1 text-xs text-muted">{fr(`Ailleurs : ${others.map(([r]) => r).join(", ")}`)}</p> : null;
      }}
    />
  );
}

// ───────────── 4. Fonctions relevées : une personne, plusieurs titres ─────────────

export async function MandatsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const people = actorsOf(d).filter((e) => e.type === "person");
  // Une casquette = un employeur (avec ses titres), ou un titre sans employeur (« président américain »)
  type Hat = { label: string; titles: Map<string, { label: string; ms: Mention[] }> };
  const rows = people
    .map((e) => {
      const hats = new Map<string, Hat>();
      for (const m of e.byNews.values()) {
        if (!m.role || !m.raw) continue;
        const aff = affiliation(m.raw);
        // Une simple action (« annonce ») n'est pas une fonction
        if (!aff && !TITLE.test(m.role)) continue;
        const k = aff ? `org:${keyOf(aff.org, true)}` : `role:${m.role}`;
        const h = hats.get(k) ?? { label: aff ? aff.org : m.raw, titles: new Map() };
        const name = aff ? aff.title : m.raw;
        const tk = name.toLowerCase();
        const ti = h.titles.get(tk) ?? { label: name, ms: [] };
        ti.ms.push(m);
        h.titles.set(tk, ti);
        hats.set(k, h);
      }
      const all = [...hats.values()];
      return { e, hats: all, n: all.reduce((n, h) => n + h.titles.size, 0) };
    })
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n || b.e.byNews.size - a.e.byNews.size);
  return (
    <div className="flex flex-col gap-5">
      {rows.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`${plural(rows.length, "personne")} ${s(rows.length, "présentée", "présentées")} sous plusieurs fonctions ${p.scope}. Les actualités ne disent pas si ces fonctions sont exercées en même temps.`)}
        </p>
      ) : (
        <Empty>{fr(`Personne n'apparaît encore avec deux employeurs ou deux titres différents ${p.scope}. Il faut qu'une même personne revienne dans plusieurs actualités.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {rows.slice(0, 30).map(({ e, hats, n }) => (
          <li key={e.key} className={card}>
            <p className="m-0 font-semibold text-fg">
              {e.name} <span className="text-xs font-normal text-subtle">{plural(n, "fonction")}</span>
            </p>
            <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
              {hats.map((h) =>
                [...h.titles.values()].map((ti) => (
                  <li key={`${h.label}-${ti.label}`} className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-body">{ti.label === h.label ? ti.label : `${ti.label} · ${h.label}`}</span>
                    <ul className="m-0 flex list-none flex-col p-0 pl-3">
                      {ti.ms.slice(0, 4).map((m) => (
                        <NewsLine key={m.r.id} r={m.r} base={p.base} />
                      ))}
                    </ul>
                    <More n={4} total={ti.ms.length} />
                  </li>
                )),
              )}
            </ul>
          </li>
        ))}
      </ul>
      <More n={30} total={rows.length} />
      <Note>{fr("Titres tels que l'IA les a notés pour chaque actualité ; deux formulations du même poste peuvent apparaître séparément.")}</Note>
      <Cover d={d} scope={p.scope} field="actors" />
    </div>
  );
}

// ───────────── 5. Qui décide : régulateurs, juges, gouvernements, et ceux qui tranchent ─────────────

export async function QuiDecideView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const groups = byActor(hits(actorsOf(d), DECIDE));
  // Statut évalué sur les mentions de la vue seulement : nom ou rôle désignant une institution publique
  const pub = (e: Ent, ms: Mention[]) =>
    PUBLIC.test(e.name.toLowerCase()) || PUBLIC_ACRONYM.test(e.name) || ms.some((m) => m.role && PUBLIC.test(m.role));
  const sorted = [...groups].sort((a, b) => Number(pub(b.e, b.ms)) - Number(pub(a.e, a.ms)) || b.ms.length - a.ms.length);
  return (
    <RoleList
      d={d} scope={p.scope} base={p.base} groups={sorted}
      intro={`${plural(groups.length, "acteur")} dont le rôle décrit une décision ${p.scope} : autorise, interdit, enquête, sanctionne ou vote. Les pouvoirs publics d'abord.`}
      none={`Aucun décideur relevé ${p.scope} : ni régulateur, ni juge, ni gouvernement dans les actualités déjà triées.`}
      note="Repéré par le rôle (régulateur, tribunal, gouvernement, autorise, interdit, enquête, amende...). « Pouvoir public » : le nom ou le rôle, dans ces actualités, désigne une institution (ministère, régulateur, tribunal, parlement...)."
      tag={(e, ms) => (pub(e, ms) ? "pouvoir public" : null)}
    />
  );
}

// ───────────── 6. Interventions et réactions : qui s'exprime ─────────────

export async function PositionsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const groups = byActor(hits(actorsOf(d), POSITION, (e) => e.type === "person"));
  return (
    <RoleList
      d={d} scope={p.scope} base={p.base} groups={groups}
      intro={`${plural(groups.length, "personne")} qui ${s(groups.length, "intervient ou réagit", "interviennent ou réagissent")} ${p.scope} : tribune, critique, mise en garde, prédiction, réaction. Le rôle ne dit pas toujours si elles parlent en leur nom.`}
      none={`Aucune intervention ni réaction relevée ${p.scope} dans les actualités déjà triées.`}
      note="Repéré par le rôle de la personne (auteur, critique, met en garde, porte-parole, plaide...). Le titre de l'actualité résume ce qu'elle dit."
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
    if (e.type !== "person") continue;
    for (const m of e.byNews.values()) {
      const aff = affiliation(m.raw);
      if (!aff) continue;
      const k = keyOf(aff.org, true);
      // Même nom normalisé seulement : « Orange » n'est pas « Orange Business »
      const inNews = (d.byId.get(m.r.id)?.actors ?? []).some((a) => a.key !== e.key && a.type !== "person" && a.key === k);
      out.push({ e, m, title: aff.title, org: aff.org, inNews });
    }
  }
  out.sort((a, b) => Number(b.inNews) - Number(a.inNews) || byImportance(a.m.r, b.m.r));
  const flagged = out.filter((x) => x.inNews).length;
  return (
    <div className="flex flex-col gap-5">
      {out.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`${plural(out.length, "mention")} avec affiliation ${p.scope} : une personne et l'employeur que lui donne son rôle${flagged ? `, dont ${flagged} où cet employeur est aussi cité dans l'actualité` : ""}.`)}
        </p>
      ) : (
        <Empty>{fr(`Aucune personne rattachée à un employeur ${p.scope} dans les actualités déjà triées.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {out.slice(0, 50).map((x) => (
          <li key={`${x.m.r.id}-${x.e.key}`} className={card}>
            <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-semibold text-fg">{x.e.name}</span>
              <span className="text-muted">
                {x.title} · {x.org}
              </span>
              {x.inNews && <span className="rounded-full border border-amber-400/40 px-2 text-xs text-amber-200">employeur cité dans l&apos;actualité</span>}
            </p>
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              <NewsLine r={x.m.r} base={p.base} />
            </ul>
          </li>
        ))}
      </ul>
      <More n={50} total={out.length} />
      <Note>{fr("Employeur lu dans le rôle noté par l'IA (« PDG d'OpenAI », « chercheur chez Meta »). Ce n'est pas une déclaration d'intérêts officielle : seulement le lien affiché par l'actualité.")}</Note>
      <Cover d={d} scope={p.scope} field="actors" />
    </div>
  );
}

// ───────────── 8. Organigramme : les personnes rangées sous leur organisation ─────────────

export async function OrganigrammeView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const actors = actorsOf(d);
  const orgName = new Map(actors.filter((e) => e.type === "org").map((e) => [e.key, e]));
  type Member = { e: Ent; titles: Set<string>; news: Set<number> };
  const orgs = new Map<string, { name: string; org: Ent | null; members: Map<string, Member> }>();
  for (const e of actors) {
    if (e.type !== "person") continue;
    for (const m of e.byNews.values()) {
      const aff = affiliation(m.raw);
      if (!aff) continue;
      const k = keyOf(aff.org, true);
      const o = orgs.get(k) ?? { name: orgName.get(k)?.name ?? aff.org, org: orgName.get(k) ?? null, members: new Map() };
      const mem = o.members.get(e.key) ?? { e, titles: new Set(), news: new Set() };
      mem.titles.add(aff.title);
      mem.news.add(m.r.id);
      o.members.set(e.key, mem);
      orgs.set(k, o);
    }
  }
  const sorted = [...orgs.entries()].sort(([, a], [, b]) => b.members.size - a.members.size || (b.org?.byNews.size ?? 0) - (a.org?.byNews.size ?? 0));
  return (
    <div className="flex flex-col gap-5">
      {sorted.length ? (
        <p className="m-0 text-sm text-muted">{fr(`Qui travaille pour qui ${p.scope} : ${plural(sorted.length, "organisation")}, avec les personnes que leur rôle y rattache.`)}</p>
      ) : (
        <Empty>{fr(`Aucune personne rattachée à une organisation ${p.scope} dans les actualités déjà triées.`)}</Empty>
      )}
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {sorted.slice(0, 40).map(([k, o]) => (
          <li key={k} className={card}>
            <p className="m-0 flex items-baseline justify-between gap-2">
              {o.org ? (
                <Link href={viewHref(p.base, "acteurs", { a: o.org.slug })} className="font-semibold text-fg hover:text-accent-fg">
                  {o.name}
                </Link>
              ) : (
                <span className="font-semibold text-fg">{o.name}</span>
              )}
              <span className="shrink-0 text-xs text-subtle">{o.org ? plural(o.org.byNews.size, "actualité") : "pas citée seule"}</span>
            </p>
            <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 border-l border-line-strong p-0 pl-3">
              {[...o.members.values()].map((m) => (
                <li key={m.e.key} className="text-sm">
                  <Link href={viewHref(p.base, "acteurs", { a: m.e.slug })} className="text-body hover:text-fg">
                    {m.e.name}
                  </Link>
                  <span className="text-muted"> · {[...m.titles].join(", ")}</span>
                  <span className="text-xs text-subtle"> · {plural(m.news.size, "actualité")}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <More n={40} total={sorted.length} />
      <Note>{fr("Rattachement lu dans le rôle de chaque personne (« PDG de Tesla », « COO de CloudBolt ») : seulement ce que les actualités disent, pas un organigramme complet.")}</Note>
      <Cover d={d} scope={p.scope} field="actors" />
    </div>
  );
}

// ───────────── 9. Rachats et alliances : les opérations entre acteurs ─────────────

export async function RachatsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  type Deal = { r: ViewRow; kind: "rachat" | "alliance"; buyers: Actor[]; targets: Actor[]; sellers: Actor[]; parties: Actor[]; partners: Actor[] };
  const deals: Deal[] = [];
  for (const r of d.rows) {
    const ex = d.byId.get(r.id);
    if (!ex) continue;
    const x: Deal = { r, kind: "alliance", buyers: [], targets: [], sellers: [], parties: [], partners: [] };
    for (const a of ex.actors) {
      if (!a.role) continue;
      const sides = [BUYER.test(a.role) && x.buyers, TARGET.test(a.role) && x.targets, SELLER.test(a.role) && x.sellers].filter((v): v is Actor[] => !!v);
      // Un seul sens reconnu : on le retient ; plusieurs, ou seulement l'opération : sens indéterminé
      if (sides.length === 1) sides[0].push(a);
      else if (sides.length > 1 || DEAL.test(a.role)) x.parties.push(a);
      else if (ALLY.test(a.role)) x.partners.push(a);
    }
    const rachat = x.buyers.length + x.targets.length + x.sellers.length + x.parties.length > 0 || ex.nature === "rachat";
    if (!rachat && !x.partners.length) continue;
    x.kind = rachat ? "rachat" : "alliance";
    deals.push(x);
  }
  deals.sort((a, b) => Number(b.kind === "rachat") - Number(a.kind === "rachat") || byImportance(a.r, b.r));
  const busy = new Map<string, { name: string; n: number }>();
  for (const x of deals) for (const a of [...x.buyers, ...x.partners]) busy.set(a.key, { name: a.name, n: (busy.get(a.key)?.n ?? 0) + 1 });
  const top = [...busy.values()].filter((b) => b.n >= 2).sort((a, b) => b.n - a.n);
  const Who = ({ as, label }: { as: Actor[]; label: string }) => (
    <span>
      <span className="sr-only">{fr(`${label} : `)}</span>
      {as.map((a, i) => (
        <span key={a.key}>
          {i ? ", " : ""}
          <span className="font-semibold text-fg">{a.name}</span> <span className="text-xs text-subtle">({a.raw})</span>
        </span>
      ))}
    </span>
  );
  return (
    <div className="flex flex-col gap-5">
      {deals.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`${plural(deals.filter((x) => x.kind === "rachat").length, "rachat")} et ${plural(deals.filter((x) => x.kind === "alliance").length, "alliance")} ${p.scope}.`)}
          {top.length ? fr(` Les plus actifs : ${top.slice(0, 5).map((b) => `${b.name} (${b.n})`).join(", ")}.`) : ""}
        </p>
      ) : (
        <Empty>{fr(`Aucun rachat ni alliance relevé ${p.scope} dans les actualités déjà triées.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {deals.slice(0, 40).map((x) => (
          <li key={x.r.id} className={card}>
            <p className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">{x.kind === "rachat" ? "Rachat" : "Alliance"}</p>
            <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {x.buyers.length > 0 && <Who as={x.buyers} label={s(x.buyers.length, "Acheteur", "Acheteurs")} />}
              {x.buyers.length > 0 && x.targets.length > 0 && <IconNext className="text-subtle" aria-hidden="true" />}
              {x.targets.length > 0 && <Who as={x.targets} label={s(x.targets.length, "Cible", "Cibles")} />}
            </p>
            {x.sellers.length > 0 && (
              <p className="m-0 mt-1 text-sm">
                <span className="text-subtle" aria-hidden="true">Vendeur : </span>
                <Who as={x.sellers} label={s(x.sellers.length, "Vendeur", "Vendeurs")} />
              </p>
            )}
            {x.parties.length > 0 && (
              <p className="m-0 mt-1 text-sm">
                <span className="text-subtle" aria-hidden="true">{fr("Parties (sens non précisé) : ")}</span>
                <Who as={x.parties} label="Parties, sens non précisé" />
              </p>
            )}
            {x.partners.length > 0 && (
              <p className="m-0 mt-1 text-sm">
                {x.kind === "rachat" && <span className="text-subtle" aria-hidden="true">Avec : </span>}
                <Who as={x.partners} label={s(x.partners.length, "Partenaire", "Partenaires")} />
              </p>
            )}
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              <NewsLine r={x.r} base={p.base} />
            </ul>
          </li>
        ))}
      </ul>
      <More n={40} total={deals.length} />
      <Note>{fr("Repéré par le rôle des acteurs (rachète, racheté, vend, partenaire, accord avec...) et par la nature de l'opération quand un montant est relevé. Quand le rôle ne nomme que l'opération (« acquisition »), le sens reste indéterminé.")}</Note>
      <Cover d={d} scope={p.scope} field="actors" />
    </div>
  );
}

// ───────────── 10. Adoption par vagues : qui s'y met, jour après jour ─────────────

export async function VaguesView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const chrono = (a: Hit, b: Hit) => t(a.m.r) - t(b.m.r);
  const all = hits(actorsOf(d), START).concat(hits(actorsOf(d), USE)).sort(chrono);
  // Un repérage par acteur et par actualité : début d'usage s'il est formulé, sinon usage signalé
  const seen = new Set<string>();
  const starts: Hit[] = [];
  const uses: Hit[] = [];
  for (const h of all) {
    const k = `${h.e.key}|${h.m.r.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    (START.test(h.m.role ?? "") ? starts : uses).push(h);
  }
  type Market = { r: ViewRow; names: string[] };
  const markets: Market[] = [];
  for (const r of d.rows) {
    const names = [...new Set((d.byId.get(r.id)?.places ?? []).filter((x) => x.how === "marche").map((x) => x.name))];
    if (names.length) markets.push({ r, names });
  }
  const days = new Map<string, { starts: Hit[]; uses: Hit[]; markets: Market[] }>();
  const dayAt = (k: string) => days.get(k) ?? days.set(k, { starts: [], uses: [], markets: [] }).get(k)!;
  for (const h of starts) dayAt(dayOf(t(h.m.r))).starts.push(h);
  for (const h of uses) dayAt(dayOf(t(h.m.r))).uses.push(h);
  for (const m of markets) dayAt(dayOf(t(m.r))).markets.push(m);
  const list = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const nMarkets = markets.reduce((n, m) => n + m.names.length, 0);
  const Hits = ({ hs }: { hs: Hit[] }) => (
    <ul className="m-0 flex list-none flex-col p-0">
      {hs.map((h) => (
        <NewsLine key={`${h.m.r.id}-${h.e.key}`} r={h.m.r} base={p.base} note={`${h.e.name} · ${h.m.raw}`} />
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col gap-5">
      {list.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`Qui commence à utiliser, déploie ou vise un marché ${p.scope}, dans l'ordre : ${plural(starts.length, "début")} d'usage, ${plural(uses.length, "usage")} ${s(uses.length, "signalé", "signalés")}, ${plural(nMarkets, "marché")} ${s(nMarkets, "visé", "visés")}.`)}
        </p>
      ) : (
        <Empty>{fr(`Aucune adoption ni ouverture de marché relevée ${p.scope} dans les actualités déjà triées.`)}</Empty>
      )}
      <ol className="m-0 flex list-none flex-col gap-5 border-l border-line-strong p-0 pl-4">
        {list.map(([day, v], i) => (
          <li key={day} className="flex flex-col gap-2">
            <h3 className="m-0 font-sans text-sm font-semibold text-fg">
              {fr(`Vague ${i + 1} : ${dayLabel(day)}`)} <span className="font-normal text-subtle">{plural(v.starts.length + v.uses.length + v.markets.length, "mouvement")}</span>
            </h3>
            {v.starts.length > 0 && <Hits hs={v.starts} />}
            {v.uses.length > 0 && (
              <section className="flex flex-col gap-0.5">
                <h4 className="m-0 text-xs font-semibold text-muted">Usages signalés</h4>
                <Hits hs={v.uses} />
              </section>
            )}
            {v.markets.length > 0 && (
              <section className="flex flex-col gap-0.5">
                <h4 className="m-0 text-xs font-semibold text-muted">Marchés visés</h4>
                <ul className="m-0 flex list-none flex-col p-0">
                  {v.markets.map((m) => (
                    <NewsLine key={m.r.id} r={m.r} base={p.base} note={fr(`marché visé : ${m.names.join(", ")}`)} />
                  ))}
                </ul>
              </section>
            )}
          </li>
        ))}
      </ol>
      <Note>{fr("Début d'usage repéré par le rôle (adopte, déploie, intègre, choisit, migre...) ; usage signalé : client, utilisateur, sans dire depuis quand ; marché visé : lieu noté « marché » par l'IA. Une vague = un jour, heure de Dubaï.")}</Note>
      <Cover d={d} scope={p.scope} />
    </div>
  );
}
