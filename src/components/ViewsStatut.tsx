/**
 * Vues du groupe C, paquet 1b (2026-11-29) : dates, statut et ton, lus dans clusters.ai_extra.
 * Ces champs sont écrits par la notation depuis le 29/11 vers 03:00 UTC (docs/tache-notation.md, étape 2) :
 *  - deadlines : échéances annoncées { date: AAAA-MM-JJ ou AAAA-MM, what }
 *  - status : confirme (annonce officielle), rapporte (presse citant des sources), rumeur
 *  - tone (-2 critique à 2 élogieux), certainty (0 à 3, confiance de l'IA dans sa note), compass, doc_lang
 * Seules les news notées depuis ont ces champs : chaque vue le dit et reste juste avec peu de données.
 * ai_extra n'est lu que pour les news affichées (les plus importantes de la période, par morceaux).
 * Composants serveur ; tout texte venu de l'IA est affiché comme texte, jamais comme HTML.
 */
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
export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
export const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
export const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-xs text-subtle">{children}</p>;
export const PENDING = "Ces informations se remplissent à chaque tri depuis le 29/11 ; reviens dans quelques heures.";
export const Pending = ({ children }: { children?: React.ReactNode }) => (
  <Empty>
    {PENDING}
    {children && <span className="mt-2 block text-sm text-subtle">{children}</span>}
  </Empty>
);
export const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
export const loupeDossier = (base: ViewBase, id: number) => viewHref(base, "loupe", { dossier: id });
export const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
export const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
export const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)} %` : "–");
/** Nombre signé à une décimale, à la française : « +0,6 », « −1,2 », « 0 » */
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
export type Extra = {
  deadlines: Deadline[];
  status: Status | null;
  tone: number | null;
  certainty: number | null;
  compass: { ouvert: number; prudence: number } | null;
  lang: string | null;
  /** Rôles des acteurs (paquet 1a), pour repérer plaignants et juges */
  roles: string[];
};
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

/** Relit ai_extra sans lui faire confiance : un champ mal formé vaut absent */
export function parseExtra(v: unknown): Extra | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const deadlines = Array.isArray(o.deadlines)
    ? o.deadlines
        .filter((d): d is Deadline => !!d && typeof d === "object" && typeof (d as Deadline).date === "string" && DATE_RE.test((d as Deadline).date) && typeof (d as Deadline).what === "string" && !!(d as Deadline).what.trim())
        .map((d) => ({ date: d.date, what: d.what.trim().slice(0, 120) }))
    : [];
  const c = o.compass as { ouvert?: unknown; prudence?: unknown } | null | undefined;
  const roles = Array.isArray(o.actors) ? o.actors.map((a) => (a && typeof a === "object" && typeof (a as { role?: unknown }).role === "string" ? String((a as { role: string }).role) : "")).filter(Boolean) : [];
  return {
    deadlines,
    status: o.status === "confirme" || o.status === "rapporte" || o.status === "rumeur" ? o.status : null,
    tone: isInt(o.tone, -2, 2) ? o.tone : null,
    certainty: isInt(o.certainty, 0, 3) ? o.certainty : null,
    compass: c && typeof c === "object" && isInt(c.ouvert, -2, 2) && isInt(c.prudence, -2, 2) ? { ouvert: c.ouvert, prudence: c.prudence } : null,
    lang: typeof o.doc_lang === "string" && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(o.doc_lang) ? o.doc_lang : null,
    roles,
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

/** Combien de news de la période ont déjà ces informations */
export const Coverage = ({ d, n, scope }: { d: WithExtra; n?: number; scope: string }) => (
  <Note>
    {plural(n ?? d.items.length, "news")} sur {d.total.toLocaleString("fr-FR")} {scope} ont déjà ces informations (notées depuis le 29/11).
    {d.read < d.total ? ` Lecture limitée aux ${d.read} plus importantes.` : ""}
  </Note>
);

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
/** « mar. 3 décembre », « décembre 2026 » ; l'année seulement si ce n'est pas l'année en cours */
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
/**
 * Écart en jours entre aujourd'hui (à Dubaï) et une échéance. Un mois entier en cours vaut 0 ;
 * un mois passé compte depuis son dernier jour, un mois à venir depuis son milieu (le 15).
 */
export function deltaOf(d: string, today: string): number {
  if (d.length === 10) return Math.round((dayMs(d) - dayMs(today)) / D);
  if (d === today.slice(0, 7)) return 0;
  return d < today.slice(0, 7) ? Math.round((dayMs(monthEnd(d)) - dayMs(today)) / D) : Math.round((dayMs(`${d}-15`) - dayMs(today)) / D);
}
export function countdown(d: string, today: string): string {
  const n = deltaOf(d, today);
  if (d.length === 7) {
    const m = monthsBetween(today.slice(0, 7), d);
    if (m === 0) return "ce mois-ci";
    if (m === 1) return "le mois prochain";
    if (m === -1) return "le mois dernier";
    return m > 0 ? `dans ${m} mois` : `il y a ${-m} mois`;
  }
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  if (n > 0) return n < 60 ? `dans ${n} j` : `dans ${Math.round(n / 30)} mois`;
  return -n < 60 ? `il y a ${-n} j` : `il y a ${Math.round(-n / 30)} mois`;
}
export const todayDubai = () => dayOf(Date.now());

type Entry = { date: string; what: string; delta: number; r: ViewRow; status: Status | null };
/** Échéances des news, en gardant une seule fois la même échéance d'un même dossier */
function entriesOf(items: Item[], today: string, keep: (delta: number) => boolean): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const { r, x } of [...items].sort((a, b) => byImportance(a.r, b.r))) {
    for (const dl of x.deadlines) {
      const delta = deltaOf(dl.date, today);
      if (!keep(delta)) continue;
      const key = `${r.dossier_id ?? `n${r.id}`}|${dl.date}|${normWhat(dl.what)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ date: dl.date, what: dl.what, delta, r, status: x.status });
    }
  }
  return out;
}
const byDate = (a: Entry, b: Entry) => a.delta - b.delta || a.date.length - b.date.length || byImportance(a.r, b.r);

/** Mots porteurs d'une échéance, sans accents ni mots vides, pour reconnaître la même échéance d'une news à l'autre */
const STOP = new Set(["avec", "pour", "dans", "sans", "plus", "mois", "annee", "entre", "leur", "leurs", "sera", "seront", "sont", "apres", "avant", "date", "debut", "prevu", "prevue", "prevus", "prevues", "attendu", "attendue", "partir", "depuis", "cette", "notre", "votre", "lancement", "sortie", "annonce", "version", "nouvelle", "nouveau", "premier", "premiere", "premiers", "premieres"]);
export const wordsOf = (s: string) =>
  new Set(
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)),
  );
const normWhat = (s: string) => [...wordsOf(s)].sort().join(" ");

// 1. Agenda des suites : pour chaque affaire, la prochaine échéance annoncée
export async function AgendaView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  if (!d.items.length) return <Pending>L&apos;agenda se construit à partir des échéances que les articles annoncent (audiences, sorties, entrées en vigueur).</Pending>;
  const today = todayDubai();
  const entries = entriesOf(d.items, today, (n) => n >= -14);
  type Group = { key: string; name: string; href: string; entries: Entry[]; next: number };
  const groups = new Map<string, Group>();
  for (const e of entries) {
    const key = e.r.dossier_id != null ? `d${e.r.dossier_id}` : `n${e.r.id}`;
    let g = groups.get(key);
    if (!g) {
      const name = (e.r.dossier_id != null && dossiers.get(e.r.dossier_id)) || title(e.r);
      g = { key, name, href: e.r.dossier_id != null ? loupeDossier(base, e.r.dossier_id) : loupe(base, e.r.id), entries: [], next: Infinity };
      groups.set(key, g);
    }
    g.entries.push(e);
  }
  for (const g of groups.values()) {
    g.entries.sort(byDate);
    const up = g.entries.find((e) => e.delta >= 0);
    g.next = up ? up.delta : 10_000 - Math.max(...g.entries.map((e) => e.delta));
  }
  const list = [...groups.values()].sort((a, b) => a.next - b.next);
  if (!list.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>
          Aucune échéance annoncée dans les news {scope} déjà notées depuis le 29/11. Essaie une{" "}
          <Link href={viewHref({ ...base, periode: "7j" }, "agenda")} className={link}>
            période plus longue
          </Link>
          .
        </Empty>
        <Coverage d={d} scope={scope} />
      </div>
    );
  const BUCKETS: [string, (g: Group) => boolean][] = [
    ["Cette semaine", (g) => g.next <= 7],
    ["Dans le mois", (g) => g.next > 7 && g.next <= 31],
    ["Plus tard", (g) => g.next > 31 && g.next < 10_000],
    ["Déjà passées (14 derniers jours)", (g) => g.next >= 10_000],
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les affaires {scope} qui ont annoncé une suite datée (audience, sortie, entrée en vigueur), de la plus proche à la plus lointaine. Une date au mois près (« décembre 2026 ») compte pour tout le mois. Clique une affaire pour la relire en entier avant d&apos;y revenir.
      </p>
      {BUCKETS.map(([name, test]) => {
        const gs = list.filter(test);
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
                      <li key={`${e.date}|${e.what}|${e.r.id}`} className={`flex flex-col gap-0.5 text-sm ${e.delta < 0 ? "text-subtle" : "text-body"}`}>
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-semibold tabular-nums">{dateLabel(e.date, today)}</span>
                          <span className={`text-xs ${e.date.length === 10 && e.delta >= 0 && e.delta <= 3 ? "text-accent" : "text-subtle"}`}>{countdown(e.date, today)}</span>
                        </span>
                        <span>{e.what}</span>
                      </li>
                    ))}
                  </ul>
                  {g.entries.length > 4 && <Note>et {plural(g.entries.length - 4, "autre échéance")}</Note>}
                </li>
              ))}
            </ul>
            {gs.length > 20 && <Note>20 affaires affichées sur {gs.length}.</Note>}
          </section>
        );
      })}
      <Coverage d={d} scope={scope} />
    </div>
  );
}

// 2. Tableau des départs : toutes les échéances à venir, dans l'ordre, comme un tableau d'aéroport
export async function DepartsView({ supabase, rows, scope, base }: ViewProps) {
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  if (!d.items.length) return <Pending />;
  const today = todayDubai();
  const list = entriesOf(d.items, today, (n) => n >= 0 && n <= 120).sort(byDate);
  if (!list.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune échéance à venir dans les news {scope} déjà notées depuis le 29/11.</Empty>
        <Coverage d={d} scope={scope} />
      </div>
    );
  const shown = list.slice(0, 40);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les prochaines échéances annoncées dans les news {scope}, toutes affaires confondues, sur quatre mois. La dernière colonne dit d&apos;où vient l&apos;info : une date tirée d&apos;une rumeur peut ne jamais « décoller ».
      </p>
      <div className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="hidden grid-cols-[9.5rem_6rem_1fr_7rem] gap-3 border-b border-line-strong px-4 py-2 text-xs font-semibold uppercase tracking-widest text-subtle sm:grid">
          <span>Date</span>
          <span>Départ</span>
          <span>Échéance et news</span>
          <span>Info</span>
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {shown.map((e) => {
            const soon = e.delta <= 2 && e.date.length === 10;
            return (
              <li key={`${e.date}|${e.what}|${e.r.id}`} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, e.r.id)} className="grid min-h-11 grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-raised sm:grid-cols-[9.5rem_6rem_1fr_7rem] sm:items-baseline">
                  <span className="text-sm font-semibold tabular-nums text-fg">{dateLabel(e.date, today)}</span>
                  <span className={`text-right text-xs font-semibold uppercase tracking-wide sm:text-left ${soon ? "text-accent" : "text-subtle"}`}>{countdown(e.date, today)}</span>
                  <span className="col-span-2 flex min-w-0 flex-col gap-0.5 sm:col-span-1">
                    <span className="text-body">{e.what}</span>
                    <span className="flex min-w-0 items-baseline gap-2 text-xs text-subtle">
                      <Dot slug={e.r.category} />
                      <span className="truncate">{title(e.r)}</span>
                    </span>
                  </span>
                  <span className="col-span-2 sm:col-span-1">
                    <StatusTag s={e.status} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {list.length > shown.length && <Note>40 échéances affichées sur {list.length}.</Note>}
      <Coverage d={d} scope={scope} />
    </div>
  );
}

// 3. Confirmé, rapporté, rumeur : ce qui est sûr, et ce qui ne l'est pas encore
export async function StatutView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const withStatus = d.items.filter((i) => i.x.status);
  if (!withStatus.length) return <Pending>Chaque news dira si elle repose sur une annonce officielle, sur des sources de presse ou sur une rumeur.</Pending>;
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
                  Voir les {c.list.length}
                </Link>
              )}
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

type DossierNews = { id: number; title_fr: string | null; first_at: string; dossier_id: number; x: Extra };
/** Toutes les news (déjà notées avec leurs champs IA) des dossiers présents dans la période, au plus 120 dossiers */
async function dossierNews(supabase: ViewProps["supabase"], rows: ViewRow[]): Promise<{ by: Map<number, DossierNews[]>; error: boolean }> {
  const ids: number[] = [];
  for (const r of [...rows].sort(byImportance)) if (r.dossier_id != null && !ids.includes(r.dossier_id) && ids.length < 120) ids.push(r.dossier_id);
  const by = new Map<number, DossierNews[]>();
  for (const part of chunks(ids, 60)) {
    const { data, error } = await fetchPaged<{ id: number; title_fr: string | null; first_at: string; dossier_id: number; ai_extra: unknown }>(
      (from, to) =>
        supabase
          .from("clusters")
          .select("id, title_fr, first_at, dossier_id, ai_extra")
          .in("dossier_id", part)
          .not("ai_extra", "is", null)
          .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
          .order("id")
          .range(from, to),
      3000,
    );
    if (error) return { by, error: true };
    for (const c of data) {
      const x = parseExtra(c.ai_extra);
      if (!x) continue;
      const l = by.get(c.dossier_id);
      const n = { id: c.id, title_fr: c.title_fr, first_at: c.first_at, dossier_id: c.dossier_id, x };
      if (l) l.push(n);
      else by.set(c.dossier_id, [n]);
    }
  }
  for (const l of by.values()) l.sort((a, b) => Date.parse(a.first_at) - Date.parse(b.first_at) || a.id - b.id);
  return { by, error: false };
}
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short" });
/** Écart lisible entre deux échéances, au jour près si les deux sont précises, sinon au mois près */
function shiftOf(a: string, b: string): { dir: 1 | -1 | 0; label: string } {
  if (a.length === 10 && b.length === 10) {
    const n = Math.round((dayMs(b) - dayMs(a)) / D);
    if (!n) return { dir: 0, label: "" };
    const abs = Math.abs(n);
    return { dir: n > 0 ? 1 : -1, label: abs < 45 ? plural(abs, "jour") : `${Math.round(abs / 30)} mois` };
  }
  const m = monthsBetween(a.slice(0, 7), b.slice(0, 7));
  if (!m) return { dir: 0, label: "" };
  return { dir: m > 0 ? 1 : -1, label: `${Math.abs(m)} mois` };
}

// 4. Dates déplacées : une même échéance annoncée à des dates différentes au fil d'un dossier
export async function DatesDeplaceesView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  if (!rows.some((r) => r.dossier_id != null)) return <Empty>Aucune news rattachée à un dossier {scope}.</Empty>;
  const { by, error } = await dossierNews(supabase, rows);
  if (error) return <Failed />;
  const withDates = [...by.values()].filter((l) => l.some((n) => n.x.deadlines.length));
  if (!withDates.length) return <Pending>Une date déplacée apparaît quand deux news d&apos;un même dossier annoncent la même échéance à des dates différentes.</Pending>;
  const today = todayDubai();
  type Move = { dossier: number; what: string; from: { date: string; news: DossierNews }; to: { date: string; news: DossierNews }; dir: 1 | -1; label: string };
  const moves: Move[] = [];
  let kept = 0;
  let precised = 0;
  for (const l of withDates) {
    // Chaque échéance d'une news est comparée à la plus récente échéance semblable d'une news antérieure du dossier
    const seen: { date: string; words: Set<string>; news: DossierNews }[] = [];
    const done = new Set<string>();
    for (const n of l) {
      const mine: typeof seen = [];
      for (const dl of n.x.deadlines) {
        const words = wordsOf(dl.what);
        mine.push({ date: dl.date, words, news: n });
        const prev = [...seen].reverse().find((p) => [...words].some((w) => p.words.has(w)));
        if (!prev) continue;
        const key = `${prev.news.id}|${prev.date}|${dl.date}`;
        if (done.has(key)) continue;
        done.add(key);
        const s = shiftOf(prev.date, dl.date);
        if (s.dir === 0) {
          if (prev.date.length !== dl.date.length) precised++;
          else kept++;
          continue;
        }
        moves.push({ dossier: n.dossier_id, what: dl.what, from: { date: prev.date, news: prev.news }, to: { date: dl.date, news: n }, dir: s.dir, label: s.label });
      }
      seen.push(...mine);
    }
  }
  moves.sort((a, b) => Date.parse(b.to.news.first_at) - Date.parse(a.to.news.first_at));
  const intro = (
    <p className="m-0 text-sm text-muted">
      Les dossiers {scope} dont deux news annoncent la même échéance (même sujet dans sa description) à des dates différentes. Toutes les news du dossier comptent, même plus anciennes que la période, dès qu&apos;elles ont été notées depuis le 29/11. Un glissement peut venir d&apos;un vrai report ou d&apos;une imprécision de l&apos;article : relis les deux news.
    </p>
  );
  const stats = (
    <Note>
      {plural(withDates.length, "dossier")} avec des échéances · {plural(kept, "date")} restée{kept > 1 ? "s" : ""} identique{kept > 1 ? "s" : ""} · {plural(precised, "date")} seulement précisée{precised > 1 ? "s" : ""} (du mois au jour)
    </Note>
  );
  if (!moves.length)
    return (
      <div className="flex flex-col gap-4">
        {intro}
        <Empty>Aucune date n&apos;a bougé pour l&apos;instant dans ces dossiers.</Empty>
        {stats}
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      {intro}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {moves.slice(0, 30).map((m) => (
          <li key={`${m.from.news.id}|${m.to.news.id}|${m.from.date}|${m.to.date}`} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4">
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={loupeDossier(base, m.dossier)} className="font-serif text-base/6 font-semibold text-fg hover:text-accent">
                {dossiers.get(m.dossier) ?? m.to.news.title_fr ?? "Dossier"}
              </Link>
              <span className={`text-xs font-semibold uppercase tracking-wide ${m.dir > 0 ? "text-rose-300" : "text-fresh"}`}>
                {m.dir > 0 ? "Repoussée" : "Avancée"} de {m.label}
              </span>
            </span>
            <span className="text-sm text-body">{m.what}</span>
            <span className="grid gap-1 text-sm sm:grid-cols-2">
              {[m.from, m.to].map((p, i) => (
                <Link key={i} href={loupe(base, p.news.id)} className={`flex flex-col rounded-lg border border-line px-3 py-2 hover:border-accent/50 ${i ? "" : "opacity-80"}`}>
                  <span className={`font-semibold tabular-nums ${i ? "text-fg" : "text-muted line-through decoration-subtle/60"}`}>{dateLabel(p.date, today)}</span>
                  <span className="text-xs text-subtle">
                    selon la news du {shortDay(p.news.first_at)} : {p.news.title_fr ?? "Sans titre"}
                  </span>
                </Link>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {moves.length > 30 && <Note>30 glissements affichés sur {moves.length}.</Note>}
      {stats}
    </div>
  );
}

// 5. Maturation : les affaires passées de la rumeur ou de la presse à la confirmation officielle
export async function MaturationView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  if (!rows.some((r) => r.dossier_id != null)) return <Empty>Aucune news rattachée à un dossier {scope}.</Empty>;
  const { by, error } = await dossierNews(supabase, rows);
  if (error) return <Failed />;
  const chains = [...by.entries()]
    .map(([id, l]) => ({ id, steps: l.filter((n) => n.x.status) as (DossierNews & { x: Extra & { status: Status } })[] }))
    .filter((c) => c.steps.length >= 2);
  if (!chains.length) return <Pending>La maturation se lit sur les dossiers d&apos;au moins deux news notées depuis le 29/11 : une rumeur, puis la presse, puis l&apos;annonce officielle.</Pending>;
  type Chain = (typeof chains)[number] & { delay: number | null };
  const confirmed: Chain[] = [];
  const waiting: Chain[] = [];
  let direct = 0;
  for (const c of chains) {
    const firstDoubt = c.steps.findIndex((s) => s.x.status !== "confirme");
    const statuses = new Set(c.steps.map((s) => s.x.status));
    if (!statuses.has("confirme")) waiting.push({ ...c, delay: null });
    else if (firstDoubt >= 0) {
      const conf = c.steps.slice(firstDoubt).find((s) => s.x.status === "confirme");
      if (conf) confirmed.push({ ...c, delay: Date.parse(conf.first_at) - Date.parse(c.steps[firstDoubt].first_at) });
      else if (c.steps[0].x.status === "confirme") direct++;
    } else direct++;
  }
  const last = (c: Chain) => Date.parse(c.steps[c.steps.length - 1].first_at);
  confirmed.sort((a, b) => last(b) - last(a));
  waiting.sort((a, b) => last(b) - last(a));
  const chainCard = (c: Chain) => (
    <li className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-4">
      <Link href={loupeDossier(base, c.id)} className="font-serif text-base/6 font-semibold text-fg hover:text-accent">
        {dossiers.get(c.id) ?? c.steps[0].title_fr ?? "Dossier"}
      </Link>
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0" aria-label="Statut de chaque news, de la plus ancienne à la plus récente">
        {c.steps.slice(-6).map((s, i) => (
          <li key={s.id} className="flex items-center gap-2">
            {i > 0 && (
              <svg width="14" height="10" viewBox="0 0 14 10" className="text-subtle" aria-hidden="true">
                <path d="M1 5h11m-3-3 3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <Link href={loupe(base, s.id)} className="flex flex-col hover:opacity-80" title={s.title_fr ?? undefined}>
              <StatusTag s={s.x.status} />
              <span className="text-[11px] text-subtle">{shortDay(s.first_at)}</span>
            </Link>
          </li>
        ))}
      </ol>
      {c.delay != null && <Note>Confirmée {c.delay < D ? "dans la journée" : `après ${plural(Math.round(c.delay / D), "jour")}`}.</Note>}
    </li>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les dossiers {scope} vus à travers l&apos;origine de leurs news successives : une affaire mûrit quand une rumeur ou un article de presse est suivi d&apos;une annonce officielle. {plural(direct, "dossier")} {direct > 1 ? "ont" : "a"} été confirmé{direct > 1 ? "s" : ""} d&apos;emblée et ne {direct > 1 ? "sont" : "est"} pas listé{direct > 1 ? "s" : ""}.
      </p>
      {[
        { name: "Confirmées après coup", list: confirmed, none: "Aucune affaire n'est encore passée d'une rumeur ou d'un article de presse à une confirmation." },
        { name: "Encore à confirmer", list: waiting, none: "Aucune affaire ne repose seulement sur la presse ou la rumeur." },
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
        </section>
      ))}
      <Note>Seules les news notées depuis le 29/11 portent un statut : les dossiers plus anciens n&apos;ont pas encore leur début.</Note>
    </div>
  );
}

// 6. Procès en cours : les affaires judiciaires, leur prochaine audience et l'origine de l'info
const LEGAL = word(
  "procès|plainte|plaintes|porte plainte|poursuit|poursuivent|poursuivi|poursuivie|poursuivis|poursuites|tribunal|tribunaux|juge|juges|jugement|jugé|jugée|cour d'appel|cour suprême|justice|condamné|condamnée|condamnés|condamnation|amende|amendes|action collective|recours collectif|class action|audience|antitrust|accusé de|accusée de|accusés de|litige|contentieux|inculpé|inculpée|inculpation|procureur|procureure|verdict|lawsuit|sues|sued|attaque en justice|attaquent en justice|devant la justice|en justice",
);
const LEGAL_ROLE = /plaign|accus|défend|poursui|juge|tribunal|procureur|cour\b|justice|avocat/i;
export async function ProcesView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const extra = new Map(d.items.map((i) => [i.r.id, i.x]));
  const hits = rows.filter((r) => LEGAL.test(r.title_fr ?? "") || (extra.get(r.id)?.roles ?? []).some((x) => LEGAL_ROLE.test(x)));
  if (!hits.length) return <Empty>Aucune affaire judiciaire repérée {scope}. Les procès se repèrent au titre (plainte, tribunal, amende…) et, depuis le 29/11, au rôle des acteurs (plaignant, juge).</Empty>;
  const today = todayDubai();
  type Case = { key: string; name: string; href: string; news: ViewRow[]; next: { date: string; what: string } | null };
  const cases = new Map<string, Case>();
  for (const r of [...hits].sort((a, b) => Date.parse(b.first_at) - Date.parse(a.first_at))) {
    const key = r.dossier_id != null ? `d${r.dossier_id}` : `n${r.id}`;
    let c = cases.get(key);
    if (!c) {
      c = { key, name: (r.dossier_id != null && dossiers.get(r.dossier_id)) || title(r), href: r.dossier_id != null ? loupeDossier(base, r.dossier_id) : loupe(base, r.id), news: [], next: null };
      cases.set(key, c);
    }
    c.news.push(r);
    for (const dl of extra.get(r.id)?.deadlines ?? []) {
      if (deltaOf(dl.date, today) < 0) continue;
      if (!c.next || deltaOf(dl.date, today) < deltaOf(c.next.date, today)) c.next = dl;
    }
  }
  const list = [...cases.values()].sort((a, b) => (a.next ? 0 : 1) - (b.next ? 0 : 1) || (a.next && b.next ? deltaOf(a.next.date, today) - deltaOf(b.next.date, today) : 0) || RANK[b.news[0].m] - RANK[a.news[0].m] || Date.parse(b.news[0].first_at) - Date.parse(a.news[0].first_at));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les affaires judiciaires {scope} : plaintes, procès, amendes, enquêtes antitrust. Celles qui ont une prochaine audience ou décision annoncée viennent d&apos;abord. Le statut dit si la dernière news s&apos;appuie sur une annonce officielle ou sur la presse.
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
                  <span className="font-semibold text-accent-fg">
                    {dateLabel(c.next.date, today)} · {countdown(c.next.date, today)}
                  </span>
                  <span className="text-body">{c.next.what}</span>
                </span>
              ) : (
                <Note>Pas de prochaine étape datée.</Note>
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
      {d.items.length ? <Coverage d={d} scope={scope} /> : <Note>{PENDING.replace("Ces informations", "Les audiences et les statuts")}</Note>}
    </div>
  );
}
