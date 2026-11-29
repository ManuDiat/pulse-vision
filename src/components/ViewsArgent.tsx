/**
 * Vues du groupe C, paquet 1c (2026-11-29) : argent et produits. Elles lisent clusters.ai_extra, rempli par la notation
 * depuis le 29/11 vers 03:00 UTC (champs money et product, et actors pour les doubles casquettes ; voir collector/ai/fields.ts
 * et la migration 0040). Seules les news triées depuis portent ces champs : chaque vue dit sur combien de news elle s'appuie.
 * ai_extra n'est lu que pour les news de la période, en morceaux, et seulement les clés utiles.
 * Composants serveur ; les textes écrits par l'IA sont affichés comme texte, jamais comme HTML.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { IconCheck, IconEmpty, IconWarning } from "@/components/Icons";
import { dayLabel, dayOf, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

// ───────────── Petits outils d'affichage ─────────────

const WAIT = "Ces informations se remplissent à chaque tri depuis le 29/11 ; reviens dans quelques heures.";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <div className="m-0 flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">
    <IconEmpty size={20} className="text-subtle" />
    {children}
  </div>
);
const Failed = () => <Empty>Les données n’ont pas pu être lues. Réessaie dans un instant.</Empty>;
const Caution = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 flex items-start gap-2 text-xs text-subtle">
    <IconWarning size={14} className="mt-0.5" />
    <span>{children}</span>
  </p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const day = (r: ViewRow) => dayLabel(dayOf(t(r)));
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 items-baseline gap-2">
        <Dot slug={r.category} />
        {title(r)}
      </span>
      {note && <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
    </Link>
  </li>
);
const H2 = ({ id, children, note }: { id: string; children: React.ReactNode; note?: string }) => (
  <h2 id={id} className="m-0 flex items-baseline gap-2 font-sans text-base/6 font-semibold text-fg">
    {children}
    {note && <span className="text-sm font-normal text-subtle">{note}</span>}
  </h2>
);

/** Montant en dollars à la française : « 2,5 Md$ », « 300 M$ », « 25 000 $ » */
export function usd(v: number): string {
  const n = (x: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: x < 100 ? 1 : 0 });
  if (v >= 1e9) return `${n(v / 1e9)} Md$`;
  if (v >= 1e6) return `${n(v / 1e6)} M$`;
  return `${Math.round(v).toLocaleString("fr-FR")} $`;
}
const pctText = (x: number) => `${x.toLocaleString("fr-FR", { maximumFractionDigits: x < 10 ? 1 : 0 })} %`;

/** Clé de comparaison d'un nom : sans accents ni casse ni ponctuation, sans forme juridique */
const key = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const orgKey = (s: string) => key(s).replace(/ (inc|corp|corporation|ltd|llc|plc|sa|sas|ag|gmbh|co|group|groupe)$/, "").trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ───────────── Lecture de ai_extra ─────────────

const NATURES = ["capital", "dette", "subvention", "contrat", "rachat"] as const;
type Nature = (typeof NATURES)[number];
type Paid = "promis" | "verse";
type Money = { amount: number | null; paid: Paid | null; nature: Nature | null; valuation: number | null; investors: string[] };
type Bench = { name: string; score: number | string };
type Product = { name: string; channels: string[]; retired: string[]; price: string | null; benchmarks: Bench[] };
type Actor = { name: string; type: string | null; role: string | null };
type Extra = { money: Money | null; product: Product | null; actors: Actor[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const txt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const positive = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const texts = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => txt(x, max)).filter((x): x is string => !!x) : []);

function moneyOf(v: unknown): Money | null {
  if (!isObj(v)) return null;
  const m: Money = {
    amount: positive(v.amount_usd),
    paid: v.paid === "promis" || v.paid === "verse" ? v.paid : null,
    nature: (NATURES as readonly unknown[]).includes(v.nature) ? (v.nature as Nature) : null,
    valuation: positive(v.valuation_usd),
    investors: texts(v.investors, 120),
  };
  return m.amount || m.valuation || m.investors.length || m.nature || m.paid ? m : null;
}
function productOf(v: unknown): Product | null {
  if (!isObj(v)) return null;
  const name = txt(v.name, 120);
  if (!name) return null;
  const benchmarks = (Array.isArray(v.benchmarks) ? v.benchmarks : []).flatMap((b): Bench[] => {
    if (!isObj(b)) return [];
    const n = txt(b.name, 120);
    const s = typeof b.score === "number" && Number.isFinite(b.score) ? b.score : txt(b.score, 40);
    return n && s !== null ? [{ name: n, score: s }] : [];
  });
  return { name, channels: texts(v.channels, 40), retired: texts(v.retired, 120), price: txt(v.price, 120), benchmarks };
}
const actorsOf = (v: unknown): Actor[] =>
  (Array.isArray(v) ? v : []).flatMap((a): Actor[] => {
    const name = isObj(a) ? txt(a.name, 120) : null;
    return isObj(a) && name ? [{ name, type: txt(a.type, 10), role: txt(a.role, 80) }] : [];
  });

/** Au plus autant de news examinées (les plus importantes de la période) */
const MAX_READ = 2000;
type Read = {
  /** News de la période qui portent déjà ces champs, des plus importantes aux moins importantes */
  rows: ViewRow[];
  extra: Map<number, Extra>;
  /** News de la période, et combien ont été examinées */
  total: number;
  examined: number;
  error: boolean;
};
async function readExtras(supabase: ViewProps["supabase"], all: ViewRow[], withActors = false): Promise<Read> {
  const top = [...all].sort(byImportance).slice(0, MAX_READ);
  const cols = `id, money:ai_extra->money, product:ai_extra->product${withActors ? ", actors:ai_extra->actors" : ""}`;
  const res = await Promise.all(
    chunks(
      top.map((r) => r.id),
      200,
    ).map((part) => supabase.from("clusters").select(cols).in("id", part).not("ai_extra", "is", null)),
  );
  const extra = new Map<number, Extra>();
  let error = false;
  for (const { data, error: e } of res) {
    if (e) error = true;
    for (const raw of (data ?? []) as unknown as Record<string, unknown>[]) {
      if (typeof raw.id !== "number") continue;
      extra.set(raw.id, { money: moneyOf(raw.money), product: productOf(raw.product), actors: actorsOf(raw.actors) });
    }
  }
  return { rows: top.filter((r) => extra.has(r.id)), extra, total: all.length, examined: top.length, error };
}

/** État vide honnête : rien à lire, champs pas encore remplis, ou rien de ce genre parmi les news déjà lues */
function gate(x: Read, scope: string, count: number, none: string): React.ReactNode | null {
  if (!x.total) return <Empty>Aucune news {scope}.</Empty>;
  if (!x.extra.size) {
    if (x.error) return <Failed />;
    return (
      <Empty>
        <span>{WAIT}</span>
        <span className="text-sm text-subtle">Aucune des {plural(x.total, "news")} {scope} n’a encore été lue avec ces champs.</span>
      </Empty>
    );
  }
  if (!count)
    return (
      <Empty>
        <span>
          {none}, parmi les {plural(x.extra.size, "news")} {scope} déjà lues par l’IA.
        </span>
        <span className="text-sm text-subtle">{WAIT}</span>
      </Empty>
    );
  return null;
}
/** Sur quelle part de la période la vue s'appuie */
const Coverage = ({ x, scope }: { x: Read; scope: string }) => (
  <p className="m-0 text-xs text-subtle">
    Lu par l’IA sur {x.extra.size.toLocaleString("fr-FR")} des {plural(x.total, "news")} {scope}
    {x.examined < x.total ? ` (les ${x.examined.toLocaleString("fr-FR")} plus importantes examinées)` : ""} : seules les news triées depuis le 29/11 portent ces informations.
    {x.error ? " Une partie n’a pas pu être lue." : ""}
  </p>
);

type Deal = { r: ViewRow; m: Money; e: Extra };
const dealsOf = (x: Read): Deal[] =>
  x.rows.flatMap((r) => {
    const e = x.extra.get(r.id)!;
    return e.money ? [{ r, m: e.money, e }] : [];
  });
/** Total en comptant une seule fois un même montant repris par plusieurs news d'un même dossier */
function sumOnce(list: Deal[], pick: (d: Deal) => number | null = (d) => d.m.amount): number {
  const seen = new Set<string>();
  let s = 0;
  for (const d of list) {
    const v = pick(d);
    if (!v) continue;
    const k = `${d.r.dossier_id ?? `n${d.r.id}`}:${Math.round(v)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    s += v;
  }
  return s;
}
/** L'entreprise concernée : la première organisation citée qui n'est pas un investisseur */
const companyOf = (d: Deal) => d.e.actors.find((a) => a.type !== "person" && !d.m.investors.some((i) => orgKey(i) === orgKey(a.name)))?.name ?? null;

const PAID: { k: Paid | null; name: string; hint: string; color: string }[] = [
  { k: "verse", name: "Versé", hint: "l’argent a changé de mains (tour bouclé, rachat conclu, aide payée)", color: "var(--color-accent)" },
  { k: "promis", name: "Promis", hint: "engagement, intention, plan sur plusieurs années, accord à conclure", color: "#7FA7F5" },
  { k: null, name: "Non précisé", hint: "la news ne permet pas de trancher", color: "var(--color-line-strong)" },
];
const NATURE: Record<Nature | "_", { name: string; hint: string; color: string }> = {
  capital: { name: "Capital", hint: "levée de fonds, prise de participation", color: "var(--color-accent)" },
  dette: { name: "Dette", hint: "prêt, obligations, ligne de crédit", color: "#C98BF0" },
  subvention: { name: "Subvention", hint: "argent public, aide, crédit d’impôt", color: "#6FCF97" },
  contrat: { name: "Contrat", hint: "commande, accord commercial, achat de calcul", color: "#7FA7F5" },
  rachat: { name: "Rachat", hint: "acquisition d’une entreprise ou d’une activité", color: "#F2994A" },
  _: { name: "Non précisée", hint: "la news ne le dit pas", color: "var(--color-line-strong)" },
};

// ───────────── Argent versé ─────────────

// C. Argent versé : ce qui est réellement payé, face à ce qui n'est qu'annoncé ou promis
export async function ArgentVerseView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const deals = dealsOf(x).filter((d) => d.m.amount);
  const empty = gate(x, scope, deals.length, "Aucune news ne cite de montant");
  if (empty) return empty;
  const groups = PAID.map((g) => {
    const list = deals.filter((d) => d.m.paid === g.k).sort((a, b) => b.m.amount! - a.m.amount!);
    return { ...g, list, sum: sumOnce(list) };
  });
  const all = groups.reduce((s, g) => s + g.sum, 0) || 1;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les montants cités par les news {scope}, selon que l’argent est déjà versé ou seulement promis. Une annonce de « 100 Md$ sur cinq ans » n’est pas un virement : la barre montre quelle part des sommes annoncées
        existe vraiment aujourd’hui. Un même montant repris par plusieurs news d’un même dossier ne compte qu’une fois dans les totaux.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        {groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
            <span className="flex items-center gap-2 text-sm text-muted">
              <span className="inline-block size-2.5 rounded-full" style={{ background: g.color }} aria-hidden="true" />
              {g.name}
            </span>
            <span className="font-serif text-3xl font-bold tabular-nums text-fg">{g.sum ? usd(g.sum) : "0 $"}</span>
            <span className="text-xs text-subtle">
              {plural(g.list.length, "news")} · {g.hint}
            </span>
          </div>
        ))}
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-line" role="img" aria-label={groups.map((g) => `${g.name} ${pctText((100 * g.sum) / all)}`).join(", ")}>
        {groups.map((g) => (
          <span key={g.name} className="h-full" style={{ width: `${(100 * g.sum) / all}%`, background: g.color }} />
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {groups
          .filter((g) => g.list.length)
          .map((g) => (
            <section key={g.name} aria-labelledby={`av-${g.k ?? "x"}`} className="flex min-w-0 flex-col gap-1">
              <H2 id={`av-${g.k ?? "x"}`} note={String(g.list.length)}>
                {g.name}
              </H2>
              <ul className="m-0 flex list-none flex-col p-0">
                {g.list.slice(0, 15).map((d) => (
                  <NewsLine key={d.r.id} r={d.r} base={base} note={`${usd(d.m.amount!)}${d.m.nature ? ` · ${NATURE[d.m.nature].name.toLowerCase()}` : ""}`} />
                ))}
              </ul>
              <More shown={15} total={g.list.length} />
            </section>
          ))}
      </div>
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// ───────────── Nature des fonds ─────────────

// C. Nature des fonds : capital, dette, subvention, contrat ou rachat
export async function NatureFondsView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const deals = dealsOf(x).filter((d) => d.m.amount || d.m.nature);
  const empty = gate(x, scope, deals.length, "Aucune news ne parle d’argent");
  if (empty) return empty;
  const groups = ([...NATURES, "_"] as const)
    .map((k) => {
      const list = deals.filter((d) => (d.m.nature ?? "_") === k).sort((a, b) => (b.m.amount ?? 0) - (a.m.amount ?? 0));
      return { k, ...NATURE[k], list, sum: sumOnce(list) };
    })
    .filter((g) => g.list.length);
  const max = Math.max(1, ...groups.map((g) => g.sum));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        De quoi est fait l’argent cité dans les news {scope} : une levée de 1 Md$ (du capital) n’engage pas comme un prêt de 1 Md$ (de la dette), une aide publique ou une commande. Les barres comparent les totaux
        en dollars, un même montant repris dans un dossier ne comptant qu’une fois. Touche une ligne pour ses news.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {groups.map((g) => (
          <li key={g.k} className="rounded-xl border border-line px-4 py-3">
            <details>
              <summary className="flex min-h-11 cursor-pointer list-none flex-col gap-1.5">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="flex items-center gap-2 font-semibold text-fg">
                    <span className="inline-block size-2.5 rounded-full" style={{ background: g.color }} aria-hidden="true" />
                    {g.name}
                    <span className="text-xs font-normal text-subtle">{g.hint}</span>
                  </span>
                  <span className="text-sm tabular-nums text-muted">
                    {g.sum ? usd(g.sum) : "montant non cité"} · {plural(g.list.length, "news")}
                  </span>
                </span>
                <span className="h-2 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-2 rounded-full" style={{ width: `${g.sum ? Math.max(1.5, (100 * g.sum) / max) : 0}%`, background: g.color }} />
                </span>
              </summary>
              <ul className="m-0 mt-2 flex list-none flex-col p-0">
                {g.list.slice(0, 20).map((d) => (
                  <NewsLine
                    key={d.r.id}
                    r={d.r}
                    base={base}
                    note={`${d.m.amount ? usd(d.m.amount) : "sans montant"}${d.m.paid ? ` · ${d.m.paid === "verse" ? "versé" : "promis"}` : ""} · ${day(d.r)}`}
                  />
                ))}
              </ul>
              <More shown={20} total={g.list.length} />
            </details>
          </li>
        ))}
      </ul>
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// ───────────── Doubles casquettes ─────────────

const ROLE_KINDS: [string, RegExp][] = [
  ["client", /client|achet|achat|command|utilisat|abonn/i],
  ["partenaire", /partenai|alli|accord|collabor|coentreprise|integr/i],
  ["concurrent", /concurren|rival|adversaire|compet/i],
  ["fournisseur", /fournis|fabricant|vend|heberg|loue/i],
];
const roleKind = (role: string | null) => (role ? ROLE_KINDS.find(([, re]) => re.test(key(role)))?.[0] ?? null : null);
type Hat = { r: ViewRow; how: string; kind: string | null };

// C. Doubles casquettes : un investisseur qui est aussi client, partenaire, fournisseur ou concurrent dans d'autres news
export async function DoublesCasquettesView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, true);
  const inv = new Map<string, { name: string; deals: Deal[]; hats: Hat[] }>();
  for (const d of dealsOf(x))
    for (const name of d.m.investors) {
      const k = orgKey(name);
      if (k.length < 2) continue;
      const cur = inv.get(k) ?? { name, deals: [], hats: [] };
      if (!cur.deals.some((y) => y.r.id === d.r.id)) cur.deals.push(d);
      inv.set(k, cur);
    }
  const empty = gate(x, scope, inv.size, "Aucune news ne nomme d’investisseur");
  if (empty) return empty;
  for (const [k, v] of inv) {
    const re = k.length >= 4 ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(v.name)}(?![\\p{L}\\p{N}])`, "iu") : null;
    for (const r of x.rows) {
      if (v.deals.some((d) => d.r.id === r.id)) continue;
      const e = x.extra.get(r.id)!;
      const a = e.actors.find((y) => orgKey(y.name) === k);
      if (a) v.hats.push({ r, how: a.role ?? "cité", kind: roleKind(a.role) });
      else if (e.product && (orgKey(e.product.name) === k || orgKey(e.product.name).startsWith(`${k} `))) v.hats.push({ r, how: `produit : ${e.product.name}`, kind: "fournisseur" });
      else if (re?.test(r.title_fr ?? "")) v.hats.push({ r, how: "cité dans le titre", kind: null });
    }
  }
  const list = [...inv.values()]
    .filter((v) => v.hats.length)
    .map((v) => ({ ...v, kinds: [...new Set(v.hats.map((h) => h.kind).filter((k): k is string => !!k))] }))
    .sort((a, b) => b.kinds.length - a.kinds.length || b.hats.length - a.hats.length || a.name.localeCompare(b.name, "fr"));
  const alone = inv.size - list.length;
  if (!list.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>
          <span>
            Les {plural(inv.size, "investisseur")} nommés {scope} n’apparaissent dans aucune autre news de la période.
          </span>
          <span className="text-sm text-subtle">Essaie une période plus longue. {WAIT}</span>
        </Empty>
        <Coverage x={x} scope={scope} />
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les investisseurs nommés dans les news d’argent {scope}, quand ils reviennent ailleurs avec un autre rôle : client, partenaire, fournisseur ou concurrent. Un fonds qui finance une start-up dont il est aussi
        le client, ou un géant qui investit chez son rival, change la lecture de l’annonce. Le rôle est celui que l’IA a noté dans l’autre news, ou à défaut le simple fait d’être cité.
        {alone > 0 ? ` ${plural(alone, "autre investisseur")} n’apparai${alone > 1 ? "ssent" : "t"} nulle part ailleurs.` : ""}
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {list.slice(0, 30).map((v) => (
          <li key={v.name} className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
              <span className="font-serif text-lg font-semibold text-fg">{v.name}</span>
              <span className="flex flex-wrap gap-1.5">
                <span className="rounded-full border border-accent/50 bg-accent-soft px-2 py-0.5 text-xs text-accent-fg">investisseur · {v.deals.length}</span>
                {v.kinds.map((k) => (
                  <span key={k} className="rounded-full border border-line-strong px-2 py-0.5 text-xs text-muted">
                    {k} · {v.hats.filter((h) => h.kind === k).length}
                  </span>
                ))}
              </span>
            </span>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="flex min-w-0 flex-col">
                <span className="text-xs font-semibold uppercase tracking-wide text-subtle">Il investit</span>
                <ul className="m-0 flex list-none flex-col p-0">
                  {v.deals.slice(0, 5).map((d) => (
                    <NewsLine key={d.r.id} r={d.r} base={base} note={[companyOf(d), d.m.amount ? usd(d.m.amount) : null].filter(Boolean).join(" · ") || undefined} />
                  ))}
                </ul>
                <More shown={5} total={v.deals.length} />
              </section>
              <section className="flex min-w-0 flex-col">
                <span className="text-xs font-semibold uppercase tracking-wide text-subtle">Et ailleurs</span>
                <ul className="m-0 flex list-none flex-col p-0">
                  {v.hats.slice(0, 5).map((h) => (
                    <NewsLine key={h.r.id} r={h.r} base={base} note={h.how} />
                  ))}
                </ul>
                <More shown={5} total={v.hats.length} />
              </section>
            </div>
          </li>
        ))}
      </ul>
      <More shown={30} total={list.length} />
      <Caution>Deux noms identiques ne désignent pas toujours la même entité (une filiale, un homonyme) : ouvre la news avant d’en tirer une conclusion.</Caution>
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// ───────────── Valorisation dépliée ─────────────

// C. Valorisation dépliée : la valeur annoncée de chaque entreprise, et la part que représente l'argent levé
export async function ValorisationView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, true);
  const deals = dealsOf(x).filter((d) => d.m.valuation);
  const empty = gate(x, scope, deals.length, "Aucune news ne cite de valorisation");
  if (empty) return empty;
  // Une entreprise par ligne ; ses autres valorisations de la période en dessous
  const by = new Map<string, { name: string; list: Deal[] }>();
  for (const d of deals) {
    const name = companyOf(d);
    const k = name ? orgKey(name) : `n${d.r.id}`;
    const cur = by.get(k) ?? { name: name ?? title(d.r), list: [] };
    cur.list.push(d);
    by.set(k, cur);
  }
  const list = [...by.values()]
    .map((g) => ({ ...g, main: [...g.list].sort((a, b) => t(b.r) - t(a.r))[0] }))
    .sort((a, b) => b.main.m.valuation! - a.main.m.valuation!);
  const max = list[0].main.m.valuation!;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les valorisations citées {scope}, de la plus haute à la plus basse, avec dans chaque barre la part qu’occupe l’argent levé. Lever 2 Md$ sur 20 Md$ revient à céder environ un dixième de l’entreprise (si la
        valorisation compte déjà l’argent levé, ce que les annonces ne précisent pas toujours). Barres à la même échelle : la plus longue est {usd(max)}.
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {list.slice(0, 40).map((g) => {
          const { m, r } = g.main;
          const share = m.amount && m.amount <= m.valuation! ? (100 * m.amount) / m.valuation! : null;
          const others = g.list.filter((d) => d !== g.main && d.m.valuation !== m.valuation);
          return (
            <li key={r.id} className="flex flex-col gap-1.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 font-semibold text-fg [overflow-wrap:anywhere] hover:text-accent">
                  <Dot slug={r.category} />
                  {g.name}
                </Link>
                <span className="text-sm tabular-nums text-muted">{usd(m.valuation!)}</span>
              </span>
              <span className="relative block h-3 rounded-full bg-line" aria-hidden="true">
                <span className="absolute inset-y-0 left-0 rounded-full bg-accent/35" style={{ width: `${Math.max(1.5, (100 * m.valuation!) / max)}%` }}>
                  {share !== null && <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${Math.max(2, share)}%` }} />}
                </span>
              </span>
              <span className="text-xs tabular-nums text-subtle">
                {m.amount ? `${m.nature === "rachat" ? "rachat pour" : "levée de"} ${usd(m.amount)}${share !== null ? `, soit ${pctText(share)} de la valorisation` : ""}` : "montant levé non cité"}
                {m.paid ? ` · ${m.paid === "verse" ? "versé" : "promis"}` : ""} · {day(r)}
                {g.name !== title(r) ? ` · ${title(r)}` : ""}
              </span>
              {others.length > 0 && <span className="text-xs text-subtle">Aussi cité {scope} : {others.map((d) => `${usd(d.m.valuation!)} (${day(d.r)})`).join(", ")}.</span>}
            </li>
          );
        })}
      </ul>
      <More shown={40} total={list.length} />
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// ───────────── Produits ─────────────

const CHANNELS: [string, string, RegExp][] = [
  ["api", "API", /^api( .*)?$/],
  ["app", "Appli", /^(app|apps|appli|application|mobile|ios|android|desktop|bureau)$/],
  ["open-weights", "Poids ouverts", /^(open ?weights?|poids ouverts|open ?source|hugging ?face)$/],
  ["cli", "Ligne de commande", /^(cli|terminal|ligne de commande)$/],
  ["web", "Web", /^(web|site|site web|navigateur)$/],
  ["saas", "Service en ligne", /^(saas|cloud|service en ligne)$/],
  ["materiel", "Matériel", /^(materiel|hardware|puce|appareil|appareils)$/],
  ["sdk", "SDK", /^sdk$/],
  ["extension", "Extension", /^(extension|plugin|plug in|module)$/],
];
function channelOf(raw: string): { k: string; label: string } {
  const k = key(raw);
  const hit = CHANNELS.find(([, , re]) => re.test(k));
  return hit ? { k: hit[0], label: hit[1] } : { k, label: raw.charAt(0).toUpperCase() + raw.slice(1) };
}
type Prod = { k: string; name: string; channels: Map<string, string>; prices: { text: string; r: ViewRow }[]; news: ViewRow[]; p: Product };
/** Un produit par nom (à la casse près), avec l'union de ses canaux et ses news, de la plus importante à la moins importante */
function productsOf(x: Read): Prod[] {
  const by = new Map<string, Prod>();
  for (const r of x.rows) {
    const p = x.extra.get(r.id)!.product;
    if (!p) continue;
    const k = key(p.name);
    const cur: Prod = by.get(k) ?? { k, name: p.name, channels: new Map(), prices: [], news: [], p };
    for (const c of p.channels) {
      const ch = channelOf(c);
      if (ch.k) cur.channels.set(ch.k, ch.label);
    }
    if (p.price && !cur.prices.some((y) => key(y.text) === key(p.price!))) cur.prices.push({ text: p.price, r });
    cur.news.push(r);
    by.set(k, cur);
  }
  return [...by.values()];
}
const ProdLink = ({ p, base }: { p: Prod; base: ViewBase }) => (
  <Link href={loupe(base, p.news[0].id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-strong px-3 text-sm text-body [overflow-wrap:anywhere] hover:border-accent/50 hover:text-fg">
    <Dot slug={p.news[0].category} />
    {p.name}
    {p.news.length > 1 && <span className="text-xs tabular-nums text-subtle">{p.news.length}</span>}
  </Link>
);

// C. Canaux de sortie : par où arrivent les nouveautés (API, appli, poids ouverts, ligne de commande…)
export async function CanauxView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const prods = productsOf(x);
  const empty = gate(x, scope, prods.length, "Aucune news ne présente de produit");
  if (empty) return empty;
  const by = new Map<string, { label: string; list: Prod[] }>();
  for (const p of prods)
    for (const [k, label] of p.channels) {
      const cur = by.get(k) ?? { label, list: [] };
      cur.list.push(p);
      by.set(k, cur);
    }
  const list = [...by.entries()].sort((a, b) => b[1].list.length - a[1].list.length || a[1].label.localeCompare(b[1].label, "fr"));
  const none = prods.filter((p) => !p.channels.size).length;
  const max = Math.max(1, ...list.map(([, g]) => g.list.length));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Par où sortent les {plural(prods.length, "produit")} présentés dans les news {scope} : une API pour les développeurs, une appli pour le grand public, des poids ouverts que chacun peut télécharger, une ligne
        de commande, du matériel… Un produit peut passer par plusieurs canaux. Le chiffre sur un produit compte ses news.
        {none > 0 ? ` ${plural(none, "produit")} sans canal précisé.` : ""}
      </p>
      {list.length ? (
        <ul className="m-0 flex list-none flex-col gap-5 p-0">
          {list.map(([k, g]) => (
            <li key={k} className="flex flex-col gap-2">
              <span className="flex items-center gap-3">
                <span className="w-40 shrink-0 text-sm font-semibold text-fg">{g.label}</span>
                <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-2 rounded-full bg-accent" style={{ width: `${(100 * g.list.length) / max}%` }} />
                </span>
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-subtle">{plural(g.list.length, "produit")}</span>
              </span>
              <span className="flex flex-wrap gap-1.5">
                {g.list.slice(0, 16).map((p) => (
                  <ProdLink key={p.k} p={p} base={base} />
                ))}
              </span>
              <More shown={16} total={g.list.length} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Aucun canal précisé pour ces produits.</Empty>
      )}
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// C. Compatibilités croisées : quel produit est disponible sur quels canaux, et quels canaux vont ensemble
export async function CompatibilitesView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const prods = productsOf(x).filter((p) => p.channels.size);
  const empty = gate(x, scope, prods.length, "Aucun produit avec un canal précisé");
  if (empty) return empty;
  const freq = new Map<string, { label: string; n: number }>();
  for (const p of prods) for (const [k, label] of p.channels) freq.set(k, { label, n: (freq.get(k)?.n ?? 0) + 1 });
  const cols = [...freq.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8);
  // Paires de canaux offertes par un même produit
  const pairs = new Map<string, { a: string; b: string; list: Prod[] }>();
  for (const p of prods) {
    const ks = [...p.channels.keys()].sort();
    for (let i = 0; i < ks.length; i++)
      for (let j = i + 1; j < ks.length; j++) {
        const id = `${ks[i]}|${ks[j]}`;
        const cur = pairs.get(id) ?? { a: p.channels.get(ks[i])!, b: p.channels.get(ks[j])!, list: [] };
        cur.list.push(p);
        pairs.set(id, cur);
      }
  }
  const pairList = [...pairs.values()].sort((a, b) => b.list.length - a.list.length);
  const grid = [...prods].sort((a, b) => b.channels.size - a.channels.size).slice(0, 30);
  const multi = prods.filter((p) => p.channels.size > 1).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Où peut-on utiliser chacun des {plural(prods.length, "produit")} présentés {scope} : {plural(multi, "produit")} sur plusieurs canaux à la fois. En haut, les canaux qui vont ensemble le plus souvent (un modèle
        livré en API et en appli, par exemple) ; en dessous, la grille produit par canal.
      </p>
      {pairList.length > 0 && (
        <section aria-labelledby="cc-paires" className="flex flex-col gap-2">
          <H2 id="cc-paires">Canaux qui vont ensemble</H2>
          <ul className="m-0 flex list-none flex-col p-0">
            {pairList.slice(0, 8).map((pr) => (
              <li key={`${pr.a}|${pr.b}`} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-3">
                <span className="w-56 shrink-0 text-sm font-semibold text-fg">
                  {pr.a} + {pr.b}
                </span>
                <span className="text-sm text-muted [overflow-wrap:anywhere]">
                  {plural(pr.list.length, "produit")} : {pr.list.slice(0, 6).map((p) => p.name).join(", ")}
                  {pr.list.length > 6 ? "…" : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="cc-grille" className="flex flex-col gap-2">
        <H2 id="cc-grille" note={prods.length > grid.length ? `${grid.length} sur ${prods.length}` : undefined}>
          Grille des produits
        </H2>
        <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Grille produits par canaux, défilable">
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className="py-2 pr-3 text-left text-xs font-semibold text-subtle">
                  Produit
                </th>
                {cols.map(([k, c]) => (
                  <th key={k} scope="col" className="px-1 py-2 text-center text-xs font-semibold text-subtle">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map((p) => (
                <tr key={p.k} className="border-t border-line">
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                    <Link href={loupe(base, p.news[0].id)} className="flex items-baseline gap-2 text-body [overflow-wrap:anywhere] hover:text-fg">
                      <Dot slug={p.news[0].category} />
                      {p.name}
                    </Link>
                  </th>
                  {cols.map(([k, c]) => (
                    <td key={k} className="px-1 py-1.5 text-center">
                      {p.channels.has(k) ? (
                        <span className="inline-flex text-accent">
                          <IconCheck size={16} />
                          <span className="sr-only">{c.label}</span>
                        </span>
                      ) : (
                        <span className="text-line-strong" aria-label="non">
                          ·
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {freq.size > cols.length && <p className="m-0 text-xs text-subtle">Les {freq.size - cols.length} canaux plus rares ne sont pas en colonne.</p>}
      </section>
      <Caution>Un canal absent veut dire que la news ne le mentionne pas, pas que le produit n’y est pas.</Caution>
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// C. Modèles retirés : ce qui est arrêté ou remplacé, et avec quelle annonce
export async function RetiresView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const by = new Map<string, { old: string; by: string; r: ViewRow; more: number }>();
  for (const r of x.rows) {
    const p = x.extra.get(r.id)!.product;
    for (const old of p?.retired ?? []) {
      const k = key(old);
      const cur = by.get(k);
      if (cur) cur.more++;
      else by.set(k, { old, by: p!.name, r, more: 0 });
    }
  }
  const list = [...by.values()].sort((a, b) => t(b.r) - t(a.r));
  const empty = gate(x, scope, list.length, "Aucun modèle ni produit retiré");
  if (empty) return empty;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les modèles et produits que les news {scope} disent arrêtés, retirés ou remplacés, avec le produit présenté dans la même news (souvent son successeur). Utile pour savoir quel nom ne plus utiliser et quoi
        prendre à la place. Du plus récent au plus ancien.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 60).map((e) => (
          <li key={e.old} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
              <span className="font-semibold text-muted line-through decoration-subtle/60">{e.old}</span>
              <span className="text-subtle" aria-hidden="true">
                →
              </span>
              <span className="sr-only">retiré, annoncé avec</span>
              <span className="font-semibold text-fg">{key(e.by) === key(e.old) ? "sans successeur nommé" : e.by}</span>
            </span>
            <Link href={loupe(base, e.r.id)} className="flex min-h-9 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
              <Dot slug={e.r.category} />
              {title(e.r)}
              <span className="shrink-0 text-xs text-subtle">
                {day(e.r)}
                {e.more ? ` · aussi dans ${plural(e.more, "autre news")}` : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <More shown={60} total={list.length} />
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// C. Reçus de lancement : chaque lancement résumé comme un ticket (canaux, prix, scores, ce qu'il remplace)
export async function RecusView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const prods = productsOf(x);
  const empty = gate(x, scope, prods.length, "Aucune news ne présente de produit");
  if (empty) return empty;
  // Les produits les mieux renseignés d'abord, à importance égale l'ordre de la période
  const filled = (p: Prod) => (p.channels.size ? 1 : 0) + (p.prices.length ? 1 : 0) + (p.p.benchmarks.length ? 1 : 0) + (p.p.retired.length ? 1 : 0);
  const list = prods.map((p, i) => ({ p, i })).sort((a, b) => Math.min(2, filled(b.p)) - Math.min(2, filled(a.p)) || a.i - b.i).map((y) => y.p);
  const Line = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="flex items-baseline gap-2">
      <dt className="shrink-0 text-subtle">{k}</dt>
      <span className="min-w-0 flex-1 border-b border-dotted border-line-strong" aria-hidden="true" />
      <dd className="m-0 max-w-[65%] text-right text-body [overflow-wrap:anywhere]">{v}</dd>
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Chaque lancement des news {scope} ramené à son reçu : le nom, par où on y accède, ce qu’il coûte, les scores revendiqués et ce qu’il remplace. Ce que la news ne dit pas reste marqué « non précisé ». Les
        mieux renseignés d’abord.
      </p>
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {list.slice(0, 24).map((p) => {
          const r = p.news[0];
          return (
            <li key={p.k} className="flex flex-col gap-3 rounded-lg border border-dashed border-line-strong bg-card p-4 font-mono text-xs">
              <span className="flex flex-col gap-0.5 border-b border-dashed border-line-strong pb-2 text-center">
                <span className="text-[11px] uppercase tracking-widest text-subtle">Reçu de lancement</span>
                <span className="font-sans text-base font-semibold text-fg [overflow-wrap:anywhere]">{p.name}</span>
                <span className="text-subtle">{day(r)}</span>
              </span>
              <dl className="m-0 flex flex-col gap-1.5">
                <Line k="Canaux" v={p.channels.size ? [...p.channels.values()].join(", ") : "non précisé"} />
                <Line k="Prix" v={p.prices.length ? p.prices.map((y) => y.text).join(" ; ") : "non précisé"} />
                {p.p.benchmarks.slice(0, 4).map((b, i) => (
                  <Line key={i} k={b.name} v={typeof b.score === "number" ? b.score.toLocaleString("fr-FR") : b.score} />
                ))}
                {!p.p.benchmarks.length && <Line k="Scores" v="non précisé" />}
                {p.p.retired.length > 0 && <Line k="Remplace" v={p.p.retired.join(", ")} />}
              </dl>
              <span className="flex flex-col gap-0.5 border-t border-dashed border-line-strong pt-2">
                <Link href={loupe(base, r.id)} className="font-sans text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                  {title(r)}
                </Link>
                {p.news.length > 1 && <span className="text-subtle">et {plural(p.news.length - 1, "autre news")}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <More shown={24} total={list.length} />
      <Caution>Les scores et les prix sont ceux de l’annonce, recopiés par l’IA : vérifie-les dans l’article avant de les citer.</Caution>
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// C. Ardoise tarifaire : les prix annoncés, produit par produit, comme sur une ardoise
export async function ArdoiseView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  const list = productsOf(x)
    .filter((p) => p.prices.length)
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  const empty = gate(x, scope, list.length, "Aucun prix cité");
  if (empty) return empty;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les prix cités dans les news {scope}, produit par produit, par ordre alphabétique : abonnements, prix par million de jetons, matériel. Tels qu’écrits dans la news, sans conversion. Quand deux news
        donnent des prix différents pour un même produit, les deux sont affichés avec leur date : c’est peut-être une baisse, ou deux formules.
      </p>
      <div className="rounded-2xl border border-line-strong bg-[#141a17] p-5 sm:p-7">
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {list.slice(0, 80).map((p) => (
            <li key={p.k} className="flex flex-col gap-1">
              {p.prices.map((pr, i) => (
                <span key={i} className="flex items-baseline gap-2">
                  {i === 0 ? (
                    <Link href={loupe(base, pr.r.id)} className="shrink-0 font-serif text-base font-semibold text-[#eef3ee] [overflow-wrap:anywhere] hover:text-accent">
                      {p.name}
                    </Link>
                  ) : (
                    <Link href={loupe(base, pr.r.id)} className="shrink-0 pl-4 text-xs text-[#a9b5ad] hover:text-accent">
                      autre prix
                    </Link>
                  )}
                  <span className="min-w-4 flex-1 border-b border-dotted border-[#5b6b61]" aria-hidden="true" />
                  <span className="max-w-[55%] text-right font-mono text-sm text-[#eef3ee] [overflow-wrap:anywhere]">
                    {pr.text}
                    {p.prices.length > 1 && <span className="ml-2 font-sans text-xs text-[#a9b5ad]">{day(pr.r)}</span>}
                  </span>
                </span>
              ))}
            </li>
          ))}
        </ul>
      </div>
      <More shown={80} total={list.length} />
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// ───────────── Banc d'essai ─────────────

const scoreNum = (s: number | string) => {
  if (typeof s === "number") return s;
  const m = /-?\d+(?:[.,]\d+)?/.exec(s.replace(/[  \s]/g, ""));
  return m ? Number(m[0].replace(",", ".")) : null;
};
const scoreText = (s: number | string) => (typeof s === "number" ? s.toLocaleString("fr-FR") : s);

// C. Banc d'essai : les scores revendiqués par les annonces, rangés par test, pour voir quels modèles se comparent
export async function BancView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows);
  type Test = { model: string; score: number | string; n: number | null; r: ViewRow };
  const by = new Map<string, { names: Map<string, number>; list: Test[] }>();
  for (const r of x.rows) {
    const p = x.extra.get(r.id)!.product;
    for (const b of p?.benchmarks ?? []) {
      const k = key(b.name);
      const cur = by.get(k) ?? { names: new Map<string, number>(), list: [] as Test[] };
      cur.names.set(b.name, (cur.names.get(b.name) ?? 0) + 1);
      // Un modèle par test : sa news la plus importante (x.rows est rangé par importance)
      if (!cur.list.some((y) => key(y.model) === key(p!.name))) cur.list.push({ model: p!.name, score: b.score, n: scoreNum(b.score), r });
      by.set(k, cur);
    }
  }
  const tests = [...by.entries()].map(([k, v]) => ({
    k,
    name: [...v.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
    list: v.list.every((y) => y.n !== null) ? [...v.list].sort((a, b) => b.n! - a.n!) : v.list,
    numeric: v.list.every((y) => y.n !== null),
  }));
  const empty = gate(x, scope, tests.length, "Aucune annonce ne revendique de score");
  if (empty) return empty;
  const shared = tests.filter((b) => b.list.length > 1).sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, "fr"));
  const single = tests.filter((b) => b.list.length === 1).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les scores que les annonces de modèles {scope} revendiquent, rangés par test de référence. Deux modèles ne se comparent que sur le même test : en haut, les tests où plusieurs modèles annoncent un score,
        du meilleur au moins bon ; en dessous, ceux où un seul s’est mesuré pour l’instant.
      </p>
      {shared.length ? (
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
          {shared.map((b) => {
            const max = Math.max(...b.list.map((y) => y.n ?? 0));
            return (
              <li key={b.k} className="flex flex-col gap-2 rounded-xl border border-line p-4">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-mono font-semibold text-accent [overflow-wrap:anywhere]">{b.name}</span>
                  <span className="shrink-0 text-xs text-subtle">{plural(b.list.length, "modèle")}</span>
                </span>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {b.list.map((y) => (
                    <li key={y.r.id + y.model} className="flex flex-col gap-0.5">
                      <span className="flex items-baseline justify-between gap-3 text-sm">
                        <Link href={loupe(base, y.r.id)} className="min-w-0 text-body [overflow-wrap:anywhere] hover:text-fg">
                          {y.model}
                        </Link>
                        <span className="shrink-0 font-mono tabular-nums text-fg">{scoreText(y.score)}</span>
                      </span>
                      {b.numeric && max > 0 && (
                        <span className="h-1.5 rounded-full bg-line" aria-hidden="true">
                          <span className="block h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(2, (100 * (y.n ?? 0)) / max)}%` }} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 rounded-xl border border-dashed border-line-strong px-4 py-4 text-sm text-muted">Aucun test commun à deux modèles {scope} pour l’instant. Essaie une période plus longue.</p>
      )}
      {single.length > 0 && (
        <section aria-labelledby="banc-seuls" className="flex flex-col gap-1">
          <H2 id="banc-seuls" note={String(single.length)}>
            Un seul modèle pour l’instant
          </H2>
          <ul className="m-0 flex list-none flex-col p-0">
            {single.slice(0, 30).map((b) => (
              <NewsLine key={b.k} r={b.list[0].r} base={base} note={`${b.name} · ${b.list[0].model} : ${scoreText(b.list[0].score)}`} />
            ))}
          </ul>
          <More shown={30} total={single.length} />
        </section>
      )}
      <Caution>
        Scores revendiqués par les labos eux-mêmes, pas mesurés par un tiers : les conditions (version du test, nombre d’essais, outils permis) peuvent différer. Sur quelques tests, plus bas vaut mieux ; vérifie dans
        l’article.
      </Caution>
      <Coverage x={x} scope={scope} />
    </div>
  );
}
