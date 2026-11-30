/**
 * Vues du groupe C, paquet 1b (2026-11-29) : dates, statut et ton, lus dans clusters.ai_extra.
 * Ces champs sont écrits par la notation depuis le 29/11/2026 vers 03:00 UTC (docs/tache-notation.md, étape 2) :
 *  - deadlines : échéances annoncées { date: AAAA-MM-JJ ou AAAA-MM, what }
 *  - status : confirme (annonce officielle), rapporte (presse citant des sources), rumeur
 *  - tone (-2 critique à 2 élogieux), certainty (0 à 3, confiance de l'IA dans sa note), compass, doc_lang
 * Le format (bornes, longueurs, dates réelles) est celui de collector/ai/fields.ts ; il est vérifié une fois, au chargement.
 * Seules les news notées depuis ont ces champs : chaque vue le dit et reste juste avec peu de données.
 * ai_extra n'est lu que pour les news affichées (les plus importantes de la période, par morceaux).
 * Composants serveur ; tout texte venu de l'IA est affiché comme texte, jamais comme HTML.
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { Fragment } from "react";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { dayOf, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const D = 86400_000;
export const ROWS_MAX = 900;
export const SINCE = "29 novembre 2026";
export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
export const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
export const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-xs text-subtle">{children}</p>;
export const PENDING = `Ces informations se remplissent à chaque tri depuis le ${SINCE} ; reviens dans quelques heures.`;
export const Pending = ({ children }: { children?: React.ReactNode }) => (
  <Empty>
    {PENDING}
    {children && <span className="mt-2 block text-sm text-subtle">{children}</span>}
  </Empty>
);
/** Période sans aucune actualité : rien n'est en attente de notation */
export const NoRows = ({ scope }: { scope: string }) => <Empty>Aucune actualité {scope}.</Empty>;
export const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
export const loupeDossier = (base: ViewBase, id: number) => viewHref(base, "loupe", { dossier: id });
export const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
export const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
export const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)} %` : "–");
/** Nombre signé à une décimale, à la française : « +0,6 », « −1,2 », « 0 » */
export const signed = (v: number) => {
  const r = Math.round(v * 10) / 10;
  if (r === 0) return "0";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toLocaleString("fr-FR")}`;
};
export const Dot = ({ slug }: { slug: string | null }) => (
  <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />
);
const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";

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

// ───────────── Lecture de ai_extra ─────────────

export type Status = "confirme" | "rapporte" | "rumeur";
export type Deadline = { date: string; what: string };
/** Champs relus ; null = absent ou hors du format de collector/ai/fields.ts (le champ entier est alors ignoré) */
export type Extra = {
  /** null : champ absent ou hors format ; [] : relevé, aucune échéance annoncée */
  deadlines: Deadline[] | null;
  status: Status | null;
  tone: number | null;
  certainty: number | null;
  compass: { ouvert: number; prudence: number } | null;
  /** Sous-code primaire de doc_lang, en minuscules (« en » pour « en-US ») */
  lang: string | null;
  /** Rôles des acteurs (paquet 1a), pour repérer plaignants et juges */
  roles: string[];
};
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));
/** Texte d'au plus max caractères, avec au moins un caractère non blanc (comme fields.ts) */
const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && /\S/.test(v);
/** Date réelle du calendrier, AAAA-MM-JJ ou AAAA-MM, années 1900 à 2100 (même règle que fields.ts) */
export function realDate(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12) return false;
  if (!m[3]) return true;
  const d = Number(m[3]);
  return d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
const LANG_RE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

/** 10 échéances au plus { date, what (120 caractères au plus) } ; hors format, le champ est ignoré */
function deadlinesOf(v: unknown): Deadline[] | null {
  if (!Array.isArray(v) || v.length > 10) return null;
  const list: Deadline[] = [];
  for (const d of v) {
    if (!isObj(d) || !onlyKeys(d, ["date", "what"]) || !realDate(d.date) || !isStr(d.what, 120)) return null;
    list.push({ date: d.date, what: d.what.trim() });
  }
  return list;
}
/** 5 acteurs au plus { name, type, role } ; hors format, aucun rôle n'est retenu */
function rolesOf(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 5) return [];
  const roles: string[] = [];
  for (const a of v) {
    if (!isObj(a) || !onlyKeys(a, ["name", "type", "role"]) || !isStr(a.name, 120)) return [];
    if (a.role == null) continue;
    if (!isStr(a.role, 80)) return [];
    roles.push(a.role);
  }
  return roles;
}

/** Relit ai_extra une fois, au chargement, sans lui faire confiance : un champ mal formé vaut absent */
export function parseExtra(v: unknown): Extra | null {
  if (!isObj(v)) return null;
  const c = v.compass;
  return {
    deadlines: deadlinesOf(v.deadlines),
    status: v.status === "confirme" || v.status === "rapporte" || v.status === "rumeur" ? v.status : null,
    tone: isInt(v.tone, -2, 2) ? v.tone : null,
    certainty: isInt(v.certainty, 0, 3) ? v.certainty : null,
    compass: isObj(c) && onlyKeys(c, ["ouvert", "prudence"]) && isInt(c.ouvert, -2, 2) && isInt(c.prudence, -2, 2) ? { ouvert: c.ouvert, prudence: c.prudence } : null,
    lang: typeof v.doc_lang === "string" && LANG_RE.test(v.doc_lang) ? v.doc_lang.split("-")[0] : null,
    roles: rolesOf(v.actors),
  };
}

/** ai_extra des news demandées, par morceaux (jamais toute la table) */
export async function extrasOf(supabase: ViewProps["supabase"], ids: number[]): Promise<{ map: Map<number, Extra>; error: boolean }> {
  const map = new Map<number, Extra>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("clusters").select("id, ai_extra").in("id", part).not("ai_extra", "is", null);
    if (error) return { map, error: true };
    for (const c of (data ?? []) as { id: number; ai_extra: unknown }[]) {
      const x = parseExtra(c.ai_extra);
      if (x) map.set(c.id, x);
    }
  }
  return { map, error: false };
}

export type Item = { r: ViewRow; x: Extra };
/** items : news examinées dont ai_extra est lisible ; read : news examinées ; total : news de la période */
export type WithExtra = { items: Item[]; read: number; total: number; error: boolean };
/** Les news de la période (les plus importantes d'abord, plafonnées) qui ont déjà leurs champs IA */
export async function withExtra(supabase: ViewProps["supabase"], rows: ViewRow[], max = ROWS_MAX): Promise<WithExtra> {
  const top = [...rows].sort(byImportance).slice(0, max);
  const { map, error } = await extrasOf(supabase, top.map((r) => r.id));
  const items = top.flatMap((r) => {
    const x = map.get(r.id);
    return x ? [{ r, x }] : [];
  });
  return { items, read: top.length, total: rows.length, error };
}

/** Combien des news examinées ont déjà le champ utile à la vue (n), le total de la période étant donné à part */
export const Coverage = ({ d, n, scope }: { d: WithExtra; n: number; scope: string }) => {
  const fr = (v: number) => v.toLocaleString("fr-FR");
  const has = n === 0 ? "aucune n'a encore ces informations" : `${fr(n)} ${n > 1 ? "ont" : "a"} déjà ces informations`;
  const text =
    d.read < d.total
      ? `Seules les ${fr(d.read)} actualités les plus importantes ${scope} (sur ${fr(d.total)}) ont été examinées : ${has}`
      : d.total === 1
        ? `La seule actualité ${scope} ${n ? "a déjà" : "n'a pas encore"} ces informations`
        : `Parmi les ${fr(d.total)} actualités ${scope}, ${has}`;
  return (
    <Note>
      {text} (notées depuis le {SINCE}).
    </Note>
  );
};

export const STATUS: Record<Status, { name: string; hint: string; text: string; bg: string }> = {
  confirme: { name: "Confirmé", hint: "annonce officielle de l'acteur", text: "text-fresh", bg: "bg-fresh" },
  rapporte: { name: "Rapporté", hint: "presse citant des sources", text: "text-accent", bg: "bg-accent" },
  rumeur: { name: "Rumeur", hint: "rien d'établi", text: "text-rose-300", bg: "bg-rose-400" },
};
export const STATUS_KEYS: Status[] = ["confirme", "rapporte", "rumeur"];
export const StatusTag = ({ s }: { s: Status | null }) =>
  s ? (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${STATUS[s].text}`}>
      <span className={`inline-block size-1.5 rounded-full ${STATUS[s].bg}`} aria-hidden="true" />
      {STATUS[s].name}
    </span>
  ) : (
    <span className="text-xs text-subtle">non précisé</span>
  );

// ───────────── Dates ─────────────

const monthName = (d: string) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
/** « mar. 3 décembre », « décembre 2026 » ; l'année seulement si ce n'est pas l'année en cours */
export function dateLabel(d: string, today: string): string {
  if (d.length === 7) return monthName(d);
  const sameYear = d.slice(0, 4) === today.slice(0, 4);
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const monthEnd = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
/** Écart en jours entre deux dates civiles AAAA-MM-JJ */
const daysBetween = (a: string, b: string) => Math.round((dayMs(b) - dayMs(a)) / D);
/**
 * Intervalle, en jours depuis aujourd'hui (à Dubaï), couvert par une échéance : un jour précis donne lo = hi,
 * un mois donne son premier et son dernier jour. Une échéance est à venir tant que hi ≥ 0.
 */
export function spanOf(d: string, today: string): { lo: number; hi: number } {
  if (d.length === 10) {
    const n = daysBetween(today, d);
    return { lo: n, hi: n };
  }
  return { lo: daysBetween(today, `${d}-01`), hi: daysBetween(today, monthEnd(d)) };
}
export function countdown(d: string, today: string): string {
  if (d.length === 7) {
    const m = monthsBetween(today.slice(0, 7), d);
    if (m === 0) return "ce mois-ci";
    if (m === 1) return "le mois prochain";
    if (m === -1) return "le mois dernier";
    return m > 0 ? `dans ${m} mois` : `il y a ${-m} mois`;
  }
  const n = daysBetween(today, d);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  if (n > 0) return n < 60 ? `dans ${n} j` : `dans ${Math.round(n / 30)} mois`;
  return -n < 60 ? `il y a ${-n} j` : `il y a ${Math.round(-n / 30)} mois`;
}
export const todayDubai = () => dayOf(Date.now());

/** Mots porteurs d'une échéance, sans accents ni mots vides, pour reconnaître la même échéance d'une news à l'autre */
const STOP = new Set(["avec", "pour", "dans", "sans", "plus", "mois", "annee", "entre", "leur", "leurs", "sera", "seront", "sont", "apres", "avant", "date", "debut", "prevu", "prevue", "prevus", "prevues", "attendu", "attendue", "partir", "depuis", "cette", "notre", "votre", "lancement", "sortie", "annonce", "version", "nouvelle", "nouveau", "premier", "premiere", "premiers", "premieres"]);
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
export const wordsOf = (s: string) =>
  new Set(
    fold(s)
      .split(/[^a-z0-9]+/)
      .filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)),
  );
/** Clé d'une échéance : ses mots porteurs, ou son libellé complet normalisé s'il n'en reste aucun */
const normWhat = (s: string) => {
  const w = [...wordsOf(s)].sort().join(" ");
  return w || fold(s).replace(/[^a-z0-9]+/g, " ").trim();
};
/**
 * Même échéance d'une news à l'autre : au moins deux mots porteurs communs et la moitié des mots en commun,
 * ou un seul mot porteur identique de part et d'autre. Un seul mot commun parmi d'autres ne suffit pas
 * (« lancement du produit Alpha » et « lancement du produit Bêta » restent distincts).
 */
export function sameDeadline(a: Set<string>, b: Set<string>): boolean {
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  if (!inter) return false;
  if (inter === 1) return a.size === 1 && b.size === 1;
  return inter / (a.size + b.size - inter) >= 0.5;
}

type Entry = { date: string; what: string; lo: number; hi: number; r: ViewRow; status: Status | null };
/** Échéances des news, en gardant une seule fois la même échéance d'un même dossier */
function entriesOf(items: Item[], today: string, keep: (s: { lo: number; hi: number }) => boolean): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const { r, x } of [...items].sort((a, b) => byImportance(a.r, b.r))) {
    for (const dl of x.deadlines ?? []) {
      const { lo, hi } = spanOf(dl.date, today);
      if (!keep({ lo, hi })) continue;
      const key = `${r.dossier_id ?? `n${r.id}`}|${dl.date}|${normWhat(dl.what)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ date: dl.date, what: dl.what, lo, hi, r, status: x.status });
    }
  }
  return out;
}
const byDate = (a: Entry, b: Entry) => a.lo - b.lo || a.hi - b.hi || byImportance(a.r, b.r);
/** À venir d'abord (de la plus proche à la plus lointaine), puis les passées (de la plus récente à la plus ancienne) */
const upcomingFirst = (a: Entry, b: Entry) => {
  const pa = a.hi < 0;
  const pb = b.hi < 0;
  if (pa !== pb) return pa ? 1 : -1;
  return pa ? b.hi - a.hi || byImportance(a.r, b.r) : byDate(a, b);
};
const otherDeadlines = (n: number) => `${n.toLocaleString("fr-FR")} autre${n > 1 ? "s" : ""} échéance${n > 1 ? "s" : ""}`;

// 1. Agenda des suites : pour chaque affaire, la prochaine échéance annoncée
export async function AgendaView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const dated = d.items.filter((i) => i.x.deadlines);
  if (!dated.length) return <Pending>L&apos;agenda se construit à partir des échéances que les articles annoncent (audiences, sorties, entrées en vigueur).</Pending>;
  const today = todayDubai();
  const entries = entriesOf(dated, today, (s) => s.hi >= -14);
  type Kind = "week" | "month-now" | "month" | "later" | "past";
  type Group = { key: string; name: string; href: string; entries: Entry[]; kind: Kind; order: number };
  const groups = new Map<string, Group>();
  for (const e of entries) {
    const key = e.r.dossier_id != null ? `d${e.r.dossier_id}` : `n${e.r.id}`;
    let g = groups.get(key);
    if (!g) {
      const name = (e.r.dossier_id != null && dossiers.get(e.r.dossier_id)) || title(e.r);
      g = { key, name, href: e.r.dossier_id != null ? loupeDossier(base, e.r.dossier_id) : loupe(base, e.r.id), entries: [], kind: "past", order: 0 };
      groups.set(key, g);
    }
    g.entries.push(e);
  }
  for (const g of groups.values()) {
    g.entries.sort(upcomingFirst);
    // La prochaine échéance fixe la rubrique ; un mois en cours, sans jour précis, a sa propre rubrique
    const up = g.entries[0].hi >= 0 ? g.entries[0] : null;
    if (!up) {
      g.kind = "past";
      g.order = -g.entries[0].hi;
    } else {
      g.kind = up.lo < 0 ? "month-now" : up.hi <= 7 ? "week" : up.hi <= 31 ? "month" : "later";
      g.order = up.lo * 1000 + up.hi;
    }
  }
  const list = [...groups.values()].sort((a, b) => a.order - b.order);
  const week = base.periode === "7j";
  if (!list.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>
          Aucune échéance à venir, ni passée depuis moins de 14 jours, dans les actualités {scope} déjà notées.
          {!week && (
            <>
              {" "}
              <Link href={viewHref({ ...base, periode: "7j" }, "agenda")} className={link}>
                Voir les 7 derniers jours
              </Link>
              .
            </>
          )}
        </Empty>
        <Coverage d={d} n={dated.length} scope={scope} />
      </div>
    );
  const BUCKETS: [string, Kind][] = [
    ["Dans les 7 jours", "week"],
    ["Ce mois-ci, sans jour précis", "month-now"],
    ["Dans les 31 jours", "month"],
    ["Plus tard", "later"],
    ["Déjà passées (14 derniers jours)", "past"],
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les affaires {scope} qui ont annoncé une suite datée (audience, sortie, entrée en vigueur), de la plus proche à la plus lointaine, rangées selon leur prochaine échéance. Une date au mois près (« décembre 2026 ») couvre tout le mois : elle est rangée d&apos;après son dernier jour. Clique une affaire pour la relire en entier avant d&apos;y revenir.
      </p>
      {BUCKETS.map(([name, kind]) => {
        const gs = list.filter((g) => g.kind === kind);
        if (!gs.length) return null;
        return (
          <section key={name} className="flex flex-col gap-3">
            <TierTitle note={String(gs.length)}>{name}</TierTitle>
            <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
              {gs.slice(0, 20).map((g) => (
                <li key={g.key} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-4">
                  <Link href={g.href} className="font-serif text-base/6 font-semibold text-fg hover:text-accent">
                    {g.name}
                  </Link>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {g.entries.slice(0, 4).map((e) => (
                      <li key={`${e.date}|${e.what}|${e.r.id}`} className={`flex flex-col gap-0.5 text-sm ${e.hi < 0 ? "text-subtle" : "text-body"}`}>
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-semibold tabular-nums">{dateLabel(e.date, today)}</span>
                          <span className={`text-xs ${e.date.length === 10 && e.lo >= 0 && e.lo <= 3 ? "text-accent" : "text-subtle"}`}>
                            {countdown(e.date, today)}
                            {e.hi < 0 ? " · passée" : ""}
                          </span>
                        </span>
                        <span>{e.what}</span>
                      </li>
                    ))}
                  </ul>
                  {g.entries.length > 4 && <Note>et {otherDeadlines(g.entries.length - 4)}</Note>}
                </li>
              ))}
            </ul>
            {gs.length > 20 && <Note>20 affaires affichées sur {gs.length}.</Note>}
          </section>
        );
      })}
      <Coverage d={d} n={dated.length} scope={scope} />
    </div>
  );
}

// 2. Tableau des départs : toutes les échéances à venir, dans l'ordre, comme un tableau d'aéroport
export async function DepartsView({ supabase, rows, scope, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const dated = d.items.filter((i) => i.x.deadlines);
  if (!dated.length) return <Pending />;
  const today = todayDubai();
  const list = entriesOf(dated, today, (s) => s.hi >= 0 && s.lo <= 120).sort(byDate);
  if (!list.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune échéance dans les 120 prochains jours parmi les actualités {scope} déjà notées.</Empty>
        <Coverage d={d} n={dated.length} scope={scope} />
      </div>
    );
  const shown = list.slice(0, 40);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les prochaines échéances annoncées dans les news {scope}, toutes affaires confondues, sur les 120 prochains jours. La colonne Statut dit sur quoi repose la news : une date tirée d&apos;une rumeur peut ne jamais « décoller ».
      </p>
      <div className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="hidden grid-cols-[9.5rem_6rem_1fr_7rem] gap-3 border-b border-line-strong px-4 py-2 text-xs font-semibold uppercase tracking-widest text-subtle sm:grid" aria-hidden="true">
          <span>Date</span>
          <span>Départ</span>
          <span>Échéance et news</span>
          <span>Statut</span>
        </div>
        <ul className="m-0 flex list-none flex-col p-0" aria-label="Échéances à venir">
          {shown.map((e) => {
            const soon = e.date.length === 10 && e.lo <= 2;
            return (
              <li key={`${e.date}|${e.what}|${e.r.id}`} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, e.r.id)} className="grid min-h-11 grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-raised sm:grid-cols-[9.5rem_6rem_1fr_7rem] sm:items-baseline">
                  <span className="text-sm font-semibold tabular-nums text-fg">
                    <span className="sr-only">Date : </span>
                    {dateLabel(e.date, today)}
                  </span>
                  <span className={`text-right text-xs font-semibold uppercase tracking-wide sm:text-left ${soon ? "text-accent" : "text-subtle"}`}>
                    <span className="sr-only">, départ : </span>
                    {countdown(e.date, today)}
                  </span>
                  <span className="col-span-2 flex min-w-0 flex-col gap-0.5 sm:col-span-1">
                    <span className="text-body">
                      <span className="sr-only">, échéance : </span>
                      {e.what}
                    </span>
                    <span className="flex min-w-0 items-baseline gap-2 text-xs text-subtle">
                      <Dot slug={e.r.category} />
                      <span className="truncate">
                        <span className="sr-only">, news : </span>
                        {title(e.r)}
                      </span>
                    </span>
                  </span>
                  <span className="col-span-2 sm:col-span-1">
                    <span className="sr-only">, statut : </span>
                    <StatusTag s={e.status} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {list.length > shown.length && <Note>40 échéances affichées sur {list.length}.</Note>}
      <Coverage d={d} n={dated.length} scope={scope} />
    </div>
  );
}

// 3. Confirmé, rapporté, rumeur : ce qui est sûr, et ce qui ne l'est pas encore
export async function StatutView({ supabase, rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  if (!d.items.length) return <Pending>Chaque news dira si elle repose sur une annonce officielle, sur des sources de presse ou sur une rumeur.</Pending>;
  const withStatus = d.items.filter((i) => i.x.status);
  if (!withStatus.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune des actualités {scope} déjà notées n&apos;a de statut relevé.</Empty>
        <Coverage d={d} n={0} scope={scope} />
      </div>
    );
  const only = STATUS_KEYS.find((k) => k === params.f);
  const cols = STATUS_KEYS.map((k) => ({ k, list: withStatus.filter((i) => i.x.status === k).map((i) => i.r) }));
  const n = withStatus.length;
  const max = only ? 60 : 8;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        L&apos;origine de chaque info {scope}, selon l&apos;IA qui l&apos;a lue : une annonce officielle de l&apos;acteur, la presse qui cite des sources, ou une rumeur. Une news « rapportée » peut se révéler juste ; elle n&apos;est simplement pas encore confirmée par l&apos;intéressé.
      </p>
      <div className="flex h-3 overflow-hidden rounded-full bg-line" role="img" aria-label={cols.map((c) => `${STATUS[c.k].name} ${pct(c.list.length, n)}`).join(", ")}>
        {cols.map((c) => (c.list.length ? <span key={c.k} className={STATUS[c.k].bg} style={{ width: `${(100 * c.list.length) / n}%` }} /> : null))}
      </div>
      <div className={`grid gap-4 ${only ? "" : "md:grid-cols-3"}`}>
        {cols
          .filter((c) => !only || c.k === only)
          .map((c) => (
            <section key={c.k} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-4">
              <h2 className="m-0 flex items-baseline justify-between gap-2 font-sans text-base font-semibold">
                <StatusTag s={c.k} />
                <span className="text-xs font-normal text-subtle">
                  {plural(c.list.length, "news")} · {pct(c.list.length, n)}
                </span>
              </h2>
              <p className="m-0 text-xs text-subtle">{STATUS[c.k].hint}</p>
              {c.list.length ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {c.list.slice(0, max).map((r) => (
                    <NewsLine key={r.id} r={r} base={base} note={r.m !== "mineure" ? <MagnitudeBadge m={r.m} /> : undefined} />
                  ))}
                </ul>
              ) : (
                <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
              )}
              {!only && c.list.length > max && (
                <Link href={viewHref(base, "statut", { f: c.k })} className={`text-sm ${link}`}>
                  Voir {c.list.length > 60 ? `les 60 premières sur ${c.list.length}` : `les ${c.list.length}`}
                </Link>
              )}
              {only && c.list.length > max && <Note>{max} affichées sur {c.list.length}, les plus importantes d&apos;abord.</Note>}
            </section>
          ))}
      </div>
      {only && (
        <Link href={viewHref(base, "statut")} className={`text-sm ${link}`}>
          Revenir aux trois colonnes
        </Link>
      )}
      <Coverage d={d} n={n} scope={scope} />
    </div>
  );
}

// ───────────── Dossiers dans le temps ─────────────

const DOSSIERS_MAX = 120;
type DossierNews = { id: number; title_fr: string | null; shown: string | null; first_at: string; dossier_id: number; x: Extra };
type DossierData = { by: Map<number, DossierNews[]>; kept: number; total: number; error: boolean };
/** Toutes les news (déjà notées avec leurs champs IA) des dossiers présents dans la période, au plus 120 dossiers, les plus importants */
async function dossierNews(supabase: ViewProps["supabase"], rows: ViewRow[]): Promise<DossierData> {
  const all = new Set<number>();
  for (const r of [...rows].sort(byImportance)) if (r.dossier_id != null) all.add(r.dossier_id);
  const ids = [...all].slice(0, DOSSIERS_MAX);
  const by = new Map<number, DossierNews[]>();
  for (const part of chunks(ids, 60)) {
    const { data, error } = await fetchPaged<TitleFields & { id: number; title_fr: string | null; first_at: string; dossier_id: number; ai_extra: unknown }>(
      (from, to) =>
        supabase
          .from("clusters")
          .select(`id, title_fr, first_at, dossier_id, ai_extra, ${TITLE_EXTRA}`)
          .in("dossier_id", part)
          .not("ai_extra", "is", null)
          .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
          .order("id")
          .range(from, to),
      3000,
    );
    if (error) return { by, kept: ids.length, total: all.size, error: true };
    for (const c of await withShown(data)) {
      const x = parseExtra(c.ai_extra);
      if (!x || !Number.isFinite(Date.parse(c.first_at))) continue;
      const l = by.get(c.dossier_id);
      const n = { id: c.id, title_fr: c.title_fr, shown: c.shown, first_at: c.first_at, dossier_id: c.dossier_id, x };
      if (l) l.push(n);
      else by.set(c.dossier_id, [n]);
    }
  }
  for (const l of by.values()) l.sort((a, b) => Date.parse(a.first_at) - Date.parse(b.first_at) || a.id - b.id);
  return { by, kept: ids.length, total: all.size, error: false };
}
const DossierCap = ({ d }: { d: DossierData }) =>
  d.total > d.kept ? (
    <Note>
      Calcul sur les {d.kept} dossiers les plus importants de la période, sur {d.total}.
    </Note>
  ) : null;
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short" });
/** Écart lisible entre deux échéances, au jour près si les deux sont précises, sinon au mois près */
function shiftOf(a: string, b: string): { dir: 1 | -1 | 0; label: string } {
  if (a.length === 10 && b.length === 10) {
    const n = daysBetween(a, b);
    if (!n) return { dir: 0, label: "" };
    const abs = Math.abs(n);
    return { dir: n > 0 ? 1 : -1, label: abs < 45 ? plural(abs, "jour") : `${Math.round(abs / 30)} mois` };
  }
  const m = monthsBetween(a.slice(0, 7), b.slice(0, 7));
  if (!m) return { dir: 0, label: "" };
  return { dir: m > 0 ? 1 : -1, label: `${Math.abs(m)} mois` };
}
const agree = (n: number, w: string) => `${w}${n > 1 ? "s" : ""}`;

// 4. Dates déplacées : une même échéance annoncée à des dates différentes au fil d'un dossier
export async function DatesDeplaceesView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  if (!rows.some((r) => r.dossier_id != null)) return <Empty>Aucune news rattachée à un dossier {scope}.</Empty>;
  const dd = await dossierNews(supabase, rows);
  if (dd.error) return <Failed />;
  if (!dd.by.size) return <Pending>Une date déplacée apparaît quand deux news d&apos;un même dossier annoncent la même échéance à des dates différentes.</Pending>;
  const withDates = [...dd.by.values()].filter((l) => l.some((n) => n.x.deadlines?.length));
  const today = todayDubai();
  type Move = { dossier: number; what: string; from: { date: string; news: DossierNews }; to: { date: string; news: DossierNews }; dir: 1 | -1; label: string; key: string };
  const moves: Move[] = [];
  let kept = 0;
  let precised = 0;
  let blurred = 0;
  for (const l of withDates) {
    // Chaque échéance d'une news est comparée à la plus récente échéance semblable d'une news antérieure du dossier ;
    // si cette news antérieure en a plusieurs semblables à des dates différentes, le rapprochement est ambigu et ignoré
    const seen: { date: string; words: Set<string>; news: DossierNews; idx: number }[] = [];
    for (const n of l) {
      const dls = n.x.deadlines ?? [];
      const mine: typeof seen = [];
      dls.forEach((dl, idx) => {
        const words = wordsOf(dl.what);
        mine.push({ date: dl.date, words, news: n, idx });
        let prev: (typeof seen)[number] | null = null;
        let ambiguous = false;
        for (let i = seen.length - 1; i >= 0; i--) {
          const p = seen[i];
          if (prev && p.news !== prev.news) break;
          if (!sameDeadline(p.words, words)) continue;
          if (!prev) prev = p;
          else if (p.date !== prev.date) ambiguous = true;
        }
        if (!prev || ambiguous) return;
        const s = shiftOf(prev.date, dl.date);
        if (s.dir === 0) {
          if (prev.date.length < dl.date.length) precised++;
          else if (prev.date.length > dl.date.length) blurred++;
          else kept++;
          return;
        }
        moves.push({ dossier: n.dossier_id, what: dl.what, from: { date: prev.date, news: prev.news }, to: { date: dl.date, news: n }, dir: s.dir, label: s.label, key: `${prev.news.id}|${prev.idx}|${n.id}|${idx}` });
      });
      for (const m of mine) seen.push(m);
    }
  }
  moves.sort((a, b) => Date.parse(b.to.news.first_at) - Date.parse(a.to.news.first_at));
  const intro = (
    <p className="m-0 text-sm text-muted">
      Les dossiers {scope} dont deux news annoncent la même échéance (mêmes mots distinctifs dans sa description) à des dates différentes ; les rapprochements incertains sont écartés. Toutes les news du dossier comptent, même plus anciennes que la période, dès qu&apos;elles ont été notées depuis le {SINCE}. Un glissement peut venir d&apos;un vrai report ou d&apos;une imprécision de l&apos;article : relis les deux news.
    </p>
  );
  const stats = (
    <Note>
      {plural(withDates.length, "dossier")} avec des échéances · {plural(kept, "date")} {agree(kept, "restée")} {agree(kept, "identique")} · {plural(precised, "date")} seulement {agree(precised, "précisée")} (du mois au jour) · {plural(blurred, "date")} {agree(blurred, "devenue")} moins {agree(blurred, "précise")} (du jour au mois)
    </Note>
  );
  if (!moves.length)
    return (
      <div className="flex flex-col gap-4">
        {intro}
        <Empty>{withDates.length ? "Aucune date n'a bougé pour l'instant dans ces dossiers." : "Aucune échéance relevée dans les news notées de ces dossiers."}</Empty>
        {stats}
        <DossierCap d={dd} />
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      {intro}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {moves.slice(0, 30).map((m) => (
          <li key={m.key} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4">
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={loupeDossier(base, m.dossier)} className="font-serif text-base/6 font-semibold text-fg hover:text-accent">
                {dossiers.get(m.dossier) ?? m.to.news.shown ?? m.to.news.title_fr ?? "Dossier"}
              </Link>
              <span className={`text-xs font-semibold uppercase tracking-wide ${m.dir > 0 ? "text-rose-300" : "text-fresh"}`}>
                {m.dir > 0 ? "Repoussée" : "Avancée"} de {m.label}
              </span>
            </span>
            <span className="text-sm text-body">{m.what}</span>
            <span className="grid gap-1 text-sm sm:grid-cols-2">
              {[m.from, m.to].map((p, i) => (
                <Link key={i} href={loupe(base, p.news.id)} className={`flex flex-col rounded-lg border border-line px-3 py-2 hover:border-accent/50 ${i ? "" : "opacity-80"}`}>
                  <span className={`font-semibold tabular-nums ${i ? "text-fg" : "text-muted line-through decoration-subtle/60"}`}>
                    <span className="sr-only">{i ? "Nouvelle date : " : "Date annoncée avant : "}</span>
                    {dateLabel(p.date, today)}
                  </span>
                  <span className="text-xs text-subtle">
                    selon la news du {shortDay(p.news.first_at)} : {(p.news.shown ?? p.news.title_fr) ?? "Sans titre"}
                  </span>
                </Link>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {moves.length > 30 && <Note>30 glissements affichés sur {moves.length}.</Note>}
      {stats}
      <DossierCap d={dd} />
    </div>
  );
}

// 5. Maturation : les dossiers où une annonce officielle a suivi la rumeur ou la presse
export async function MaturationView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  if (!rows.some((r) => r.dossier_id != null)) return <Empty>Aucune news rattachée à un dossier {scope}.</Empty>;
  const dd = await dossierNews(supabase, rows);
  if (dd.error) return <Failed />;
  type Step = DossierNews & { x: Extra & { status: Status } };
  type Chain = { id: number; steps: Step[]; delay: number | null; found: number[] };
  const confirmed: Chain[] = [];
  const waiting: Chain[] = [];
  let direct = 0;
  let before = 0;
  let any = false;
  for (const [id, l] of dd.by) {
    const steps = l.filter((n): n is Step => n.x.status != null);
    if (!steps.length) continue;
    any = true;
    const firstDoubt = steps.findIndex((s) => s.x.status !== "confirme");
    if (firstDoubt < 0) {
      direct++;
      continue;
    }
    const conf = steps.findIndex((s, i) => i > firstDoubt && s.x.status === "confirme");
    if (conf >= 0) {
      // Écart en jours civils à Dubaï entre la première news non confirmée et l'annonce officielle qui suit
      const delay = daysBetween(dayOf(Date.parse(steps[firstDoubt].first_at)), dayOf(Date.parse(steps[conf].first_at)));
      confirmed.push({ id, steps, delay, found: [firstDoubt, conf] });
    } else if (firstDoubt > 0) before++;
    else if (steps.length >= 2) waiting.push({ id, steps, delay: null, found: [] });
  }
  if (!any) return <Pending>La maturation se lit sur les dossiers d&apos;au moins deux news notées depuis le {SINCE} : une rumeur, puis la presse, puis l&apos;annonce officielle.</Pending>;
  const last = (c: Chain) => Date.parse(c.steps[c.steps.length - 1].first_at);
  confirmed.sort((a, b) => last(b) - last(a));
  waiting.sort((a, b) => last(b) - last(a));
  const chainCard = (c: Chain) => {
    // Les deux étapes qui fondent le classement restent visibles, complétées par les plus récentes (6 au plus)
    const keep = new Set(c.found);
    for (let i = c.steps.length - 1; i >= 0 && keep.size < 6; i--) keep.add(i);
    const idx = [...keep].sort((a, b) => a - b);
    const hidden = c.steps.length - idx.length;
    return (
      <li className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-4">
        <Link href={loupeDossier(base, c.id)} className="font-serif text-base/6 font-semibold text-fg hover:text-accent">
          {dossiers.get(c.id) ?? c.steps[0].shown ?? c.steps[0].title_fr ?? "Dossier"}
        </Link>
        <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0" aria-label="Statut des news du dossier, de la plus ancienne à la plus récente">
          {idx.map((k, j) => {
            const s = c.steps[k];
            const gap = j === 0 ? k : k - idx[j - 1] - 1;
            return (
              <li key={s.id} className="flex items-center gap-2">
                {gap > 0 && (
                  <span className="text-xs text-subtle">
                    <span aria-hidden="true">…</span>
                    <span className="sr-only">{plural(gap, "étape")} {agree(gap, "masquée")}</span>
                  </span>
                )}
                {(j > 0 || gap > 0) && (
                  <svg width="14" height="10" viewBox="0 0 14 10" className="text-subtle" aria-hidden="true">
                    <path d="M1 5h11m-3-3 3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                <Link href={loupe(base, s.id)} className="flex flex-col hover:opacity-80" title={(s.shown ?? s.title_fr) ?? undefined}>
                  <StatusTag s={s.x.status} />
                  <span className="text-[11px] text-subtle">{shortDay(s.first_at)}</span>
                </Link>
              </li>
            );
          })}
        </ol>
        {hidden > 0 && (
          <Note>
            {idx.length} étapes affichées sur {c.steps.length}.
          </Note>
        )}
        {c.delay != null && (
          <Note>
            Annonce officielle {c.delay <= 0 ? "le jour même" : `${plural(c.delay, "jour")} après`} la première news non confirmée (dates de Dubaï) ; elle peut porter sur un autre point du dossier.
          </Note>
        )}
      </li>
    );
  };
  const notListed = (n: number, what: string) => `${plural(n, "dossier")} ${what} ${n > 1 ? "ne sont" : "n'est"} pas ${agree(n, "listé")}.`;
  const outside = [
    direct ? notListed(direct, "dont toutes les news ont le statut « confirmé »") : "Aucun dossier n'a que des news confirmées.",
    before ? notListed(before, `${agree(before, "confirmé")} avant d'être ${agree(before, "repris")} par la presse ou la rumeur`) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les dossiers {scope} vus à travers l&apos;origine de leurs news successives : une news fondée sur une annonce officielle peut suivre une rumeur ou un article de presse. L&apos;IA ne vérifie pas que l&apos;annonce porte sur la même affirmation : relis les news avant de conclure. {outside}
      </p>
      {[
        { name: "Annonce officielle après coup", list: confirmed, none: "Aucun dossier n'a encore reçu d'annonce officielle après une rumeur ou un article de presse." },
        { name: "Encore sans annonce officielle", list: waiting, none: "Aucun dossier d'au moins deux news ne repose seulement sur la presse ou la rumeur." },
      ].map((s) => (
        <section key={s.name} className="flex flex-col gap-3">
          <TierTitle note={String(s.list.length)}>{s.name}</TierTitle>
          {s.list.length ? (
            <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
              {s.list.slice(0, 16).map((c) => (
                <Fragment key={c.id}>{chainCard(c)}</Fragment>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted">{s.none}</p>
          )}
          {s.list.length > 16 && <Note>16 dossiers affichés sur {s.list.length}.</Note>}
        </section>
      ))}
      <Note>Seules les news notées depuis le {SINCE} portent un statut : les dossiers plus anciens n&apos;ont pas encore leur début.</Note>
      <DossierCap d={dd} />
    </div>
  );
}

// 6. Procès en cours : les affaires judiciaires, leur prochaine échéance mentionnée et l'origine de l'info
const LEGAL = word(
  "procès|plainte|plaintes|porte plainte|poursuit|poursuivent|poursuivi|poursuivie|poursuivis|poursuites|tribunal|tribunaux|juge|juges|jugement|jugé|jugée|cour d'appel|cour suprême|justice|condamné|condamnée|condamnés|condamnation|amende|amendes|action collective|recours collectif|class action|audience|antitrust|accusé de|accusée de|accusés de|litige|contentieux|inculpé|inculpée|inculpation|procureur|procureure|verdict|lawsuit|sues|sued|attaque en justice|attaquent en justice|devant la justice|en justice",
);
/** Rôles judiciaires, par mots entiers : « chargé de juger la qualité » n'en est pas un */
const LEGAL_ROLE = word(
  "plaignant|plaignante|plaignants|plaignantes|partie civile|accusé|accusée|accusés|accusées|prévenu|prévenue|prévenus|défendeur|défenderesse|défendeurs|demandeur|demanderesse|requérant|requérante|juge|juges|magistrat|magistrate|tribunal|procureur|procureure|procureurs|avocat|avocate|avocats|avocates|cour|plaintiff|defendant|judge|prosecutor|court",
);
export async function ProcesView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const extra = new Map(d.items.map((i) => [i.r.id, i.x]));
  const hits = rows.filter((r) => LEGAL.test(r.title_fr ?? "") || (extra.get(r.id)?.roles ?? []).some((x) => LEGAL_ROLE.test(x)));
  if (!hits.length) return <Empty>Aucune affaire judiciaire repérée {scope}. Les procès se repèrent au titre (plainte, tribunal, amende…) et, depuis le {SINCE}, au rôle des acteurs (plaignant, juge).</Empty>;
  const today = todayDubai();
  type Case = { key: string; name: string; href: string; news: ViewRow[]; known: Set<string>[]; next: (Deadline & { lo: number; hi: number }) | null };
  const cases = new Map<string, Case>();
  // Des plus récentes aux plus anciennes : une échéance déjà annoncée par une news plus récente l'emporte (report)
  for (const r of [...hits].sort((a, b) => Date.parse(b.first_at) - Date.parse(a.first_at))) {
    const key = r.dossier_id != null ? `d${r.dossier_id}` : `n${r.id}`;
    let c = cases.get(key);
    if (!c) {
      c = { key, name: (r.dossier_id != null && dossiers.get(r.dossier_id)) || title(r), href: r.dossier_id != null ? loupeDossier(base, r.dossier_id) : loupe(base, r.id), news: [], known: [], next: null };
      cases.set(key, c);
    }
    c.news.push(r);
    const mine: Set<string>[] = [];
    for (const dl of extra.get(r.id)?.deadlines ?? []) {
      const w = wordsOf(dl.what);
      if (c.known.some((k) => sameDeadline(k, w))) continue;
      mine.push(w);
      const s = spanOf(dl.date, today);
      if (s.hi < 0) continue;
      if (!c.next || s.lo < c.next.lo || (s.lo === c.next.lo && s.hi < c.next.hi)) c.next = { ...dl, ...s };
    }
    for (const w of mine) if (w.size) c.known.push(w);
  }
  const list = [...cases.values()].sort(
    (a, b) => (a.next ? 0 : 1) - (b.next ? 0 : 1) || (a.next && b.next ? a.next.lo - b.next.lo : 0) || RANK[b.news[0].m] - RANK[a.news[0].m] || Date.parse(b.news[0].first_at) - Date.parse(a.news[0].first_at),
  );
  const dated = d.items.filter((i) => i.x.deadlines).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les affaires judiciaires {scope} : plaintes, procès, amendes, enquêtes antitrust. Celles dont une news mentionne une prochaine échéance datée viennent d&apos;abord ; ce peut être une audience, une décision ou une autre étape. Quand la même échéance est annoncée plusieurs fois, seule l&apos;annonce la plus récente compte. Le statut dit si la dernière news s&apos;appuie sur une annonce officielle ou sur la presse.
      </p>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {list.slice(0, 24).map((c) => {
          const latest = c.news[0];
          return (
            <li key={c.key} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-4">
              <span className="flex items-baseline justify-between gap-2">
                <Link href={c.href} className="font-serif text-base/6 font-semibold text-fg hover:text-accent">
                  {c.name}
                </Link>
                <span className="shrink-0 text-xs text-subtle">{plural(c.news.length, "news")}</span>
              </span>
              {c.next ? (
                <span className="flex flex-col rounded-lg border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm">
                  <span className="text-xs text-subtle">Prochaine échéance mentionnée</span>
                  <span className="font-semibold text-accent-fg">
                    {dateLabel(c.next.date, today)} · {countdown(c.next.date, today)}
                  </span>
                  <span className="text-body">{c.next.what}</span>
                </span>
              ) : (
                <Note>Pas de prochaine échéance datée.</Note>
              )}
              <Link href={loupe(base, latest.id)} className="flex flex-col gap-1 text-sm text-body hover:text-fg">
                <span>{title(latest)}</span>
                <span className="flex flex-wrap items-center gap-3">
                  <StatusTag s={extra.get(latest.id)?.status ?? null} />
                  {latest.m !== "mineure" && <MagnitudeBadge m={latest.m} />}
                  <span className="text-xs text-subtle">{shortDay(latest.first_at)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {list.length > 24 && <Note>24 affaires affichées sur {list.length}.</Note>}
      {d.items.length ? <Coverage d={d} n={dated} scope={scope} /> : <Note>{PENDING.replace("Ces informations", "Les échéances et les statuts")}</Note>}
    </div>
  );
}
