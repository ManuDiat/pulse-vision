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
const More = ({ shown, total }: { shown: number; total: number }) =>
  total > shown ? <p className="m-0 pt-1 text-xs text-subtle">Liste limitée : {shown.toLocaleString("fr-FR")} sur {total.toLocaleString("fr-FR")}.</p> : null;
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

/** Clé de comparaison d'un nom : sans accents ni casse ni ponctuation (lettres et chiffres de toutes écritures), jamais vide */
const key = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim() || s.trim().toLowerCase();
const orgKey = (s: string) => key(s).replace(/ (inc|corp|corporation|ltd|llc|plc|sa|sas|ag|gmbh|co|group|groupe)$/, "").trim();

// ───────────── Lecture de ai_extra ─────────────

const NATURES = ["capital", "dette", "subvention", "contrat", "rachat"] as const;
type Nature = (typeof NATURES)[number];
type Paid = "promis" | "verse";
type Money = { amount: number | null; paid: Paid | null; nature: Nature | null; valuation: number | null; investors: string[] };
type Bench = { name: string; score: number | string };
type Product = { name: string; channels: string[]; retired: string[]; price: string | null; benchmarks: Bench[] };
type Actor = { name: string; type: "org" | "person" | null; role: string | null };
type Extra = { money: Money | null; product: Product | null; actors: Actor[] };
type Field = "money" | "product" | "actors";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const txt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
/** Montant valide selon fields.ts : nombre fini, zéro compris */
const amountOf = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
/** Tableau de textes : absent ou mal formé → [], entrées invalides écartées, doublons (à la clé près) retirés */
const texts = (v: unknown, max: number) => {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).flatMap((x) => {
    const s = txt(x, max);
    if (!s || seen.has(key(s))) return [];
    seen.add(key(s));
    return [s];
  });
};

function moneyOf(v: unknown): Money | null {
  if (!isObj(v)) return null;
  const m: Money = {
    amount: amountOf(v.amount_usd),
    paid: v.paid === "promis" || v.paid === "verse" ? v.paid : null,
    nature: (NATURES as readonly unknown[]).includes(v.nature) ? (v.nature as Nature) : null,
    valuation: amountOf(v.valuation_usd),
    investors: texts(v.investors, 120),
  };
  return m.amount !== null || m.valuation !== null || m.investors.length || m.nature || m.paid ? m : null;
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
    if (!isObj(a) || !name) return [];
    return [{ name, type: a.type === "org" || a.type === "person" ? a.type : null, role: txt(a.role, 80) }];
  });

/** Au plus autant de news examinées (les plus importantes de la période) */
const MAX_READ = 2000;
type Read = {
  /** News examinées qui portent au moins un des champs demandés, des plus importantes aux moins importantes */
  rows: ViewRow[];
  /** Champs normalisés, une entrée par news de rows */
  extra: Map<number, Extra>;
  /** News de la période (une par id), et combien ont été examinées */
  total: number;
  examined: number;
  /** News examinées qui portent des champs de la nouvelle notation (ai_extra non vide) */
  noted: number;
  /** Lots de lecture, et combien sont en échec (leurs news ne sont pas comptées) */
  lots: number;
  failed: number;
};
async function readExtras(supabase: ViewProps["supabase"], all: ViewRow[], fields: Field[]): Promise<Read> {
  const uniq = [...new Map(all.map((r) => [r.id, r])).values()];
  const top = uniq.sort(byImportance).slice(0, MAX_READ);
  const cols = ["id", ...fields.map((f) => `${f}:ai_extra->${f}`)].join(", ");
  const parts = chunks(
    top.map((r) => r.id),
    200,
  );
  const res = await Promise.allSettled(parts.map((part) => supabase.from("clusters").select(cols).in("id", part).not("ai_extra", "is", null)));
  const extra = new Map<number, Extra>();
  const noted = new Set<number>();
  let failed = 0;
  for (const s of res) {
    if (s.status === "rejected" || s.value.error) {
      failed++;
      continue;
    }
    for (const raw of (s.value.data ?? []) as unknown as Record<string, unknown>[]) {
      if (typeof raw.id !== "number" || noted.has(raw.id)) continue;
      noted.add(raw.id);
      const e: Extra = { money: moneyOf(raw.money), product: productOf(raw.product), actors: actorsOf(raw.actors) };
      if (e.money || e.product || e.actors.length) extra.set(raw.id, e);
    }
  }
  return { rows: top.filter((r) => extra.has(r.id)), extra, total: uniq.length, examined: top.length, noted: noted.size, lots: parts.length, failed };
}
/** Champs d'une news, toujours définis (vides si la news n'en porte pas) */
const NONE: Extra = { money: null, product: null, actors: [] };
const extraOf = (x: Read, r: ViewRow) => x.extra.get(r.id) ?? NONE;

/** Sur quelles news la conclusion porte : les examinées, et la part illisible s'il y en a */
const examinedText = (x: Read, scope: string) =>
  `${plural(x.examined, "news")} ${scope} examinées${x.examined < x.total ? ` (les plus importantes sur ${x.total.toLocaleString("fr-FR")})` : ""}`;
const failedText = (x: Read) => (x.failed ? ` Une partie des news (${x.failed} lot${x.failed > 1 ? "s" : ""} de lecture sur ${x.lots}) n’a pas pu être lue.` : "");

/** État vide honnête : rien à lire, lecture en échec, champs pas encore remplis, ou rien de ce genre parmi les news lues */
function gate(x: Read, scope: string, count: number, none: string): React.ReactNode | null {
  if (!x.total) return <Empty>Aucune news {scope}.</Empty>;
  if (count) return null;
  if (x.failed && !x.noted) return <Failed />;
  if (!x.noted)
    return (
      <Empty>
        <span>{WAIT}</span>
        <span className="text-sm text-subtle">
          Aucune des {examinedText(x, scope)} ne porte encore les champs de la nouvelle notation.{failedText(x)}
        </span>
      </Empty>
    );
  return (
    <Empty>
      <span>
        {none} parmi les {examinedText(x, scope)}, dont {x.noted.toLocaleString("fr-FR")} portent les champs de la nouvelle notation.
      </span>
      <span className="text-sm text-subtle">
        {failedText(x)} {WAIT}
      </span>
    </Empty>
  );
}
/** Sur quelle part de la période la vue s'appuie */
const Coverage = ({ x, scope }: { x: Read; scope: string }) => (
  <p className="m-0 text-xs text-subtle">
    Sur les {examinedText(x, scope)}, {x.noted.toLocaleString("fr-FR")} portent les champs de la nouvelle notation (news triées depuis le 29/11), dont {x.extra.size.toLocaleString("fr-FR")} avec au moins
    un champ utile à cette vue.{failedText(x)}
  </p>
);

type Deal = { r: ViewRow; m: Money; e: Extra };
const dealsOf = (x: Read): Deal[] =>
  x.rows.flatMap((r) => {
    const e = extraOf(x, r);
    return e.money ? [{ r, m: e.money, e }] : [];
  });
/**
 * Une opération par dossier et par montant arrondi au dollar (sans montant : une par news), identifiée avant tout regroupement.
 * Elle garde sa news la plus récente, et le dernier statut et la dernière nature cités dans l'ordre des dates.
 * Le format n'a pas d'identifiant d'opération : deux opérations distinctes de même montant dans un dossier n'en font qu'une.
 */
function opsOf(deals: Deal[]): Deal[] {
  const by = new Map<string, Deal>();
  for (const d of [...deals].sort((a, b) => t(a.r) - t(b.r))) {
    const k = d.m.amount !== null ? `${d.r.dossier_id ?? `n${d.r.id}`}:${Math.round(d.m.amount)}` : `n${d.r.id}`;
    const cur = by.get(k);
    by.set(k, cur ? { ...d, m: { ...d.m, paid: d.m.paid ?? cur.m.paid, nature: d.m.nature ?? cur.m.nature } } : d);
  }
  return [...by.values()];
}
const sum = (list: Deal[]) => list.reduce((s, d) => s + (d.m.amount ?? 0), 0);
/** L'entreprise concernée : la première organisation citée qui n'est pas un investisseur */
const companyOf = (d: Deal) => {
  const inv = new Set(d.m.investors.map(orgKey));
  return d.e.actors.find((a) => a.type === "org" && !inv.has(orgKey(a.name)))?.name ?? null;
};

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

const OPS_NOTE =
  "Totaux estimés : un même montant repris par plusieurs news d’un même dossier compte une fois, sous le dernier statut cité ; deux opérations distinctes de même montant dans un dossier compteraient donc une seule fois.";

// C. Argent versé : ce qui est réellement payé, face à ce qui n'est qu'annoncé ou promis
export async function ArgentVerseView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["money"]);
  const ops = opsOf(dealsOf(x).filter((d) => d.m.amount !== null));
  const empty = gate(x, scope, ops.length, "Aucune news ne cite de montant");
  if (empty) return empty;
  const groups = PAID.map((g) => {
    const list = ops.filter((d) => d.m.paid === g.k).sort((a, b) => b.m.amount! - a.m.amount!);
    return { ...g, list, sum: sum(list) };
  });
  const all = groups.reduce((s, g) => s + g.sum, 0);
  const pct = (v: number) => (all > 0 ? (100 * v) / all : 0);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les montants cités par les news {scope}, selon que l’argent est décrit comme déjà versé ou seulement promis. Une annonce de « 100 Md$ sur cinq ans » n’est pas un virement : la barre indique la part des
        montants que les actualités décrivent comme déjà versés. {OPS_NOTE}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        {groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
            <span className="flex items-center gap-2 text-sm text-muted">
              <span className="inline-block size-2.5 rounded-full" style={{ background: g.color }} aria-hidden="true" />
              {g.name}
            </span>
            <span className="font-serif text-3xl font-bold tabular-nums text-fg">{usd(g.sum)}</span>
            <span className="text-xs text-subtle">
              {all > 0 ? `${pctText(pct(g.sum))} du total · ` : ""}
              {plural(g.list.length, "opération")} · {g.hint}
            </span>
          </div>
        ))}
      </div>
      {all > 0 && (
        <div className="flex h-3 overflow-hidden rounded-full bg-line" aria-hidden="true">
          {groups.map((g) => (
            <span key={g.name} className="h-full" style={{ width: `${pct(g.sum)}%`, background: g.color }} />
          ))}
        </div>
      )}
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
  const x = await readExtras(supabase, rows, ["money"]);
  const ops = opsOf(dealsOf(x).filter((d) => d.m.amount !== null || d.m.nature));
  const empty = gate(x, scope, ops.length, "Aucune news ne parle d’argent");
  if (empty) return empty;
  const groups = ([...NATURES, "_"] as const)
    .map((k) => {
      const list = ops.filter((d) => (d.m.nature ?? "_") === k).sort((a, b) => (b.m.amount ?? -1) - (a.m.amount ?? -1));
      return { k, ...NATURE[k], list, sum: sum(list), cited: list.some((d) => d.m.amount !== null) };
    })
    .filter((g) => g.list.length);
  const max = Math.max(0, ...groups.map((g) => g.sum));
  const all = groups.reduce((s, g) => s + g.sum, 0);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        De quoi est fait l’argent cité dans les news {scope} : une levée de 1 Md$ (du capital) n’engage pas comme un prêt de 1 Md$ (de la dette), une aide publique ou une commande. Les barres comparent les totaux
        en dollars. {OPS_NOTE} Déplier une catégorie pour voir les actualités.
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
                    {g.cited ? usd(g.sum) : "montant non cité"}
                    {g.cited && all > 0 ? ` (${pctText((100 * g.sum) / all)})` : ""} · {plural(g.list.length, "opération")}
                  </span>
                </span>
                <span className="h-2 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-2 rounded-full" style={{ width: `${max > 0 ? (100 * g.sum) / max : 0}%`, background: g.color }} />
                </span>
              </summary>
              <ul className="m-0 mt-2 flex list-none flex-col p-0">
                {g.list.slice(0, 20).map((d) => (
                  <NewsLine
                    key={d.r.id}
                    r={d.r}
                    base={base}
                    note={`${d.m.amount !== null ? usd(d.m.amount) : "sans montant"}${d.m.paid ? ` · ${d.m.paid === "verse" ? "versé" : "promis"}` : ""} · ${day(d.r)}`}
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

/** Mots de rôle, en mots entiers sur la clé du rôle (sans accents ni casse) */
const ROLE_KINDS: [string, RegExp][] = [
  ["client", /(?<![\p{L}\p{N}])(clients?|clientes?|acheteurs?|acheteuses?|achete|achat|commande|commandes|utilisateurs?|utilisatrices?|utilise|abonnes?|customers?|buyers?)(?![\p{L}\p{N}])/u],
  ["partenaire", /(?<![\p{L}\p{N}])(partenaires?|partenariats?|allies?|alliees?|alliances?|accords?|collaborations?|collabore|coentreprises?|partners?|partnership)(?![\p{L}\p{N}])/u],
  ["concurrent", /(?<![\p{L}\p{N}])(concurrents?|concurrentes?|concurrence|rivals?|rivales?|rivaux|adversaires?|competiteurs?|competitors?)(?![\p{L}\p{N}])/u],
  ["fournisseur", /(?<![\p{L}\p{N}])(fournisseurs?|fabricants?|vendeurs?|vend|hebergeurs?|heberge|loueurs?|loue|prestataires?|suppliers?|vendors?|providers?)(?![\p{L}\p{N}])/u],
];
const roleKinds = (role: string | null) => (role ? ROLE_KINDS.filter(([, re]) => re.test(key(role))).map(([k]) => k) : []);
/** Une apparition par news : les rôles notés par l'IA (dédupliqués), ou une simple mention au rôle inconnu */
type Hat = { r: ViewRow; how: string; kinds: string[] };
/** Le nom normalisé apparaît-il comme mot entier dans le texte normalisé ? */
const hasWord = (text: string, k: string) => ` ${key(text)} `.includes(` ${k} `);

// C. Doubles casquettes : un investisseur qui est aussi client, partenaire, fournisseur ou concurrent dans d'autres news
export async function DoublesCasquettesView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["money", "product", "actors"]);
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
    for (const r of x.rows) {
      if (v.deals.some((d) => d.r.id === r.id)) continue;
      const e = extraOf(x, r);
      const as = e.actors.filter((y) => orgKey(y.name) === k);
      if (as.length) {
        const roles = [...new Map(as.flatMap((a) => (a.role ? [[key(a.role), a.role] as const] : []))).values()];
        const kinds = [...new Set(roles.flatMap(roleKinds))];
        v.hats.push({ r, how: roles.length ? roles.join(" ; ") : "cité, rôle non noté", kinds });
      } else if (e.product && (orgKey(e.product.name) === k || orgKey(e.product.name).startsWith(`${k} `)))
        v.hats.push({ r, how: `nom proche du produit ${e.product.name}, rôle non noté`, kinds: [] });
      else if (k.length >= 3 && hasWord(r.title_fr ?? "", k)) v.hats.push({ r, how: "cité dans le titre, rôle non noté", kinds: [] });
    }
  }
  const list = [...inv.values()]
    .filter((v) => v.hats.length)
    .map((v) => ({ ...v, kinds: [...new Set(v.hats.flatMap((h) => h.kinds))] }))
    .sort((a, b) => b.kinds.length - a.kinds.length || b.hats.length - a.hats.length || a.name.localeCompare(b.name, "fr"));
  const alone = inv.size - list.length;
  if (!list.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>
          <span>
            {inv.size > 1 ? `Les ${plural(inv.size, "investisseur")} nommés ${scope} n’apparaissent` : `Le seul investisseur nommé ${scope} n’apparaît`} dans aucune autre des news examinées.
          </span>
          <span className="text-sm text-subtle">Essaie une période plus longue. {WAIT}</span>
        </Empty>
        <Coverage x={x} scope={scope} />
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les investisseurs nommés dans les news d’argent {scope}, quand ils reviennent dans d’autres news : client, partenaire, fournisseur ou concurrent. Un fonds qui finance une start-up dont il est aussi le
        client, ou un géant qui investit chez son rival, change la lecture de l’annonce. Seul le rôle noté par l’IA dans l’autre news donne une étiquette ; un nom simplement cité, dans le titre ou proche d’un
        nom de produit, reste au rôle non noté. Ce rôle peut concerner une autre entreprise que celle qu’il finance.
        {alone > 0 ? ` ${alone > 1 ? `${plural(alone, "autre investisseur")} n’apparaissent` : "Un autre investisseur n’apparaît"} nulle part ailleurs.` : ""}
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
                    {k} · {v.hats.filter((h) => h.kinds.includes(k)).length}
                  </span>
                ))}
              </span>
            </span>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="flex min-w-0 flex-col">
                <span className="text-xs font-semibold uppercase tracking-wide text-subtle">Il investit</span>
                <ul className="m-0 flex list-none flex-col p-0">
                  {v.deals.slice(0, 5).map((d) => (
                    <NewsLine key={d.r.id} r={d.r} base={base} note={[companyOf(d), d.m.amount !== null ? usd(d.m.amount) : null].filter(Boolean).join(" · ") || undefined} />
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

/** Le montant selon sa nature : seule une levée en capital se rapporte à une part de l'entreprise */
const AMOUNT_LABEL: Record<Nature | "_", string> = {
  capital: "levée de",
  dette: "dette de",
  subvention: "subvention de",
  contrat: "contrat de",
  rachat: "rachat pour",
  _: "montant cité :",
};
/** Largeur exacte ; une valeur non nulle garde un repère de 2 px pour rester visible */
const barStyle = (pct: number) => ({ width: `${pct}%`, minWidth: pct > 0 ? "2px" : undefined });

// C. Valorisation dépliée : la valeur annoncée de chaque entreprise, et la part que représente l'argent levé
export async function ValorisationView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["money", "actors"]);
  const deals = dealsOf(x).filter((d) => d.m.valuation !== null);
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
        Les valorisations citées {scope}, de la plus haute à la plus basse. Pour une levée en capital, la barre foncée montre la part qu’occupe l’argent levé : lever 2 Md$ sur 20 Md$ revient à céder environ un
        dixième de l’entreprise si la valorisation compte déjà l’argent levé (post-investissement), ce que les annonces ne précisent pas toujours. Une dette, une subvention, un contrat ou un rachat ne cède pas de
        part de capital : leur montant est donné sans pourcentage. Barres à la même échelle : la plus longue est {usd(max)}.
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {list.slice(0, 40).map((g) => {
          const { m, r } = g.main;
          const v = m.valuation!;
          const share = m.nature === "capital" && m.amount !== null && v > 0 && m.amount <= v ? (100 * m.amount) / v : null;
          const others = g.list.filter((d) => d !== g.main && d.m.valuation !== m.valuation);
          return (
            <li key={r.id} className="flex flex-col gap-1.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 font-semibold text-fg [overflow-wrap:anywhere] hover:text-accent">
                  <Dot slug={r.category} />
                  {g.name}
                </Link>
                <span className="text-sm tabular-nums text-muted">{usd(v)}</span>
              </span>
              <span className="relative block h-3 rounded-full bg-line" aria-hidden="true">
                <span className="absolute inset-y-0 left-0 rounded-full bg-accent/35" style={barStyle(max > 0 ? (100 * v) / max : 0)}>
                  {share !== null && <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={barStyle(share)} />}
                </span>
              </span>
              <span className="text-xs tabular-nums text-subtle">
                {m.amount !== null
                  ? `${AMOUNT_LABEL[m.nature ?? "_"]} ${usd(m.amount)}${share !== null ? `, soit ${pctText(share)} de la valorisation` : ""}`
                  : "montant non cité"}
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
  ["open-weights", "Poids ouverts", /^(open ?weights?|poids ouverts)$/],
  // Sans mention explicite des poids : rien ne dit qu'ils sont téléchargeables
  ["open-source", "Open source", /^(open ?source|code ouvert)$/],
  ["hugging-face", "Hugging Face", /^hugging ?face$/],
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
    const p = extraOf(x, r).product;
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
  const x = await readExtras(supabase, rows, ["product"]);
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
        de commande, du matériel… « Open source » et « Hugging Face » restent à part tant que la news ne dit pas que les poids sont publiés. Un produit peut passer par plusieurs canaux. Le chiffre sur un
        produit compte ses news.
        {none > 0 ? ` ${none > 1 ? `${plural(none, "produit")} sans canal précisé` : "Un produit sans canal précisé"}.` : ""}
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
      ) : (
        <Empty>Aucun canal précisé pour ces produits.</Empty>
      )}
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// C. Compatibilités croisées : quel produit est disponible sur quels canaux, et quels canaux vont ensemble
export async function CompatibilitesView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["product"]);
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
        Les canaux mentionnés pour {prods.length > 1 ? `chacun des ${plural(prods.length, "produit")} présentés` : "le produit présenté"} {scope}, toutes ses news de la période réunies :{" "}
        {multi > 1 ? `${plural(multi, "produit")} ont` : multi === 1 ? "un produit a" : "aucun produit n’a"} plusieurs canaux mentionnés au cours de la période. En haut, les canaux le plus souvent cités pour un
        même produit (un modèle en API et en appli, par exemple) ; en dessous, la grille produit par canal.
      </p>
      {pairList.length > 0 && (
        <section aria-labelledby="cc-paires" className="flex flex-col gap-2">
          <H2 id="cc-paires">Canaux cités pour un même produit</H2>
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
          <More shown={8} total={pairList.length} />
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
                      ) : (
                        <span className="text-line-strong">
                          <span aria-hidden="true">·</span>
                          <span className="sr-only">non mentionné</span>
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

// C. Modèles retirés : ce qui est annoncé comme arrêté ou retiré, et avec quelle annonce
export async function RetiresView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["product"]);
  // Un retrait par nom normalisé : son annonce la plus récente (avec son produit), et les news distinctes qui le citent
  const by = new Map<string, { old: string; by: string; r: ViewRow; ids: Set<number> }>();
  for (const r of x.rows) {
    const p = extraOf(x, r).product;
    if (!p) continue;
    for (const old of p.retired) {
      const k = key(old);
      const cur = by.get(k);
      if (!cur) by.set(k, { old, by: p.name, r, ids: new Set([r.id]) });
      else {
        cur.ids.add(r.id);
        if (t(r) > t(cur.r)) Object.assign(cur, { old, by: p.name, r });
      }
    }
  }
  const list = [...by.entries()].sort((a, b) => t(b[1].r) - t(a[1].r));
  const empty = gate(x, scope, list.length, "Aucun modèle ni produit retiré");
  if (empty) return empty;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les modèles et produits que les news {scope} disent arrêtés ou retirés, avec le produit présenté dans la même news. Le format ne dit pas si ce produit remplace le retrait : ouvre la news pour le savoir.
        Utile pour repérer les noms à ne plus utiliser. Du plus récent au plus ancien.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 60).map(([k, e]) => {
          const more = e.ids.size - 1;
          return (
            <li key={k} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                <span className="font-semibold text-muted line-through decoration-subtle/60">{e.old}</span>
                <span className="text-subtle">{key(e.by) === key(e.old) ? "retrait annoncé" : "retrait annoncé avec"}</span>
                {key(e.by) !== key(e.old) && <span className="font-semibold text-fg">{e.by}</span>}
              </span>
              <Link href={loupe(base, e.r.id)} className="flex min-h-9 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                <Dot slug={e.r.category} />
                {title(e.r)}
                <span className="shrink-0 text-xs text-subtle">
                  {day(e.r)}
                  {more ? ` · aussi dans ${more > 1 ? plural(more, "autre news") : "une autre news"}` : ""}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <More shown={60} total={list.length} />
      <Coverage x={x} scope={scope} />
    </div>
  );
}

// C. Reçus de lancement : chaque lancement résumé comme un ticket (canaux, prix, scores, retraits cités)
export async function RecusView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["product"]);
  const prods = productsOf(x);
  const empty = gate(x, scope, prods.length, "Aucune news ne présente de produit");
  if (empty) return empty;
  // Les produits les mieux renseignés d'abord, à égalité l'ordre de la période (importance)
  const filled = (p: Prod) => (p.channels.size ? 1 : 0) + (p.prices.length ? 1 : 0) + (p.p.benchmarks.length ? 1 : 0) + (p.p.retired.length ? 1 : 0);
  const list = prods
    .map((p, i) => ({ p, i, f: filled(p) }))
    .sort((a, b) => b.f - a.f || a.i - b.i)
    .map((y) => y.p);
  // Pointillés entre le nom et la valeur : pseudo-élément du dt, rien entre dt et dd
  const Line = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="flex items-baseline gap-2">
      <dt className="flex min-w-0 flex-1 items-baseline gap-2 text-subtle after:min-w-4 after:flex-1 after:border-b after:border-dotted after:border-line-strong after:content-['']">{k}</dt>
      <dd className="m-0 max-w-[65%] text-right text-body [overflow-wrap:anywhere]">{v}</dd>
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Chaque lancement des news {scope} ramené à son reçu : le nom, par où on y accède, ce qu’il coûte, les scores revendiqués et les retraits cités dans la même annonce. Ce que la news ne dit pas reste marqué
        « non précisé ». Les mieux renseignés d’abord.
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
                  <Line key={i} k={b.name} v={scoreText(b.score)} />
                ))}
                {!p.p.benchmarks.length && <Line k="Scores" v="non précisé" />}
                <Line k="Retraits cités" v={p.p.retired.length ? p.p.retired.join(", ") : "non précisé"} />
              </dl>
              <span className="flex flex-col gap-0.5 border-t border-dashed border-line-strong pt-2">
                <Link href={loupe(base, r.id)} className="font-sans text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                  {title(r)}
                </Link>
                {p.news.length > 1 && <span className="text-subtle">et {p.news.length > 2 ? plural(p.news.length - 1, "autre news") : "une autre news"}</span>}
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
  const x = await readExtras(supabase, rows, ["product"]);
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
                    <Link href={loupe(base, pr.r.id)} className="min-w-0 shrink font-serif text-base font-semibold text-[#eef3ee] [overflow-wrap:anywhere] hover:text-accent">
                      {p.name}
                    </Link>
                  ) : (
                    <Link href={loupe(base, pr.r.id)} className="min-w-0 shrink pl-4 text-xs text-[#a9b5ad] hover:text-accent">
                      autre prix<span className="sr-only"> de {p.name}, dans « {title(pr.r)} »</span>
                    </Link>
                  )}
                  <span className="min-w-4 flex-1 border-b border-dotted border-[#5b6b61]" aria-hidden="true" />
                  <span className="max-w-[55%] shrink-0 text-right font-mono text-sm text-[#eef3ee] [overflow-wrap:anywhere]">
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

/**
 * Score entièrement reconnu : un nombre, ou un texte qui n'est qu'un nombre (éventuellement suivi de %).
 * Une fraction, une plage, une durée ou tout autre texte reste en texte brut et n'est pas classé.
 */
const scoreNum = (s: number | string): { n: number; pct: boolean } | null => {
  if (typeof s === "number") return Number.isFinite(s) ? { n: s, pct: false } : null;
  const m = /^(-?\d+(?:[.,]\d+)?)(%?)$/.exec(s.replace(/[\s  ]/g, ""));
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) ? { n, pct: m[2] === "%" } : null;
};
const scoreText = (s: number | string) => (typeof s === "number" ? s.toLocaleString("fr-FR") : s);

// C. Banc d'essai : les scores revendiqués par les annonces, rangés par test, pour voir quels modèles se comparent
export async function BancView({ supabase, rows, scope, base }: ViewProps) {
  const x = await readExtras(supabase, rows, ["product"]);
  type Test = { model: string; score: number | string; n: { n: number; pct: boolean } | null; r: ViewRow };
  const by = new Map<string, { names: Map<string, number>; list: Test[] }>();
  for (const r of x.rows) {
    const p = extraOf(x, r).product;
    if (!p) continue;
    for (const b of p.benchmarks) {
      const k = key(b.name);
      const cur = by.get(k) ?? { names: new Map<string, number>(), list: [] as Test[] };
      cur.names.set(b.name, (cur.names.get(b.name) ?? 0) + 1);
      // Un modèle par test : sa news la plus importante (x.rows est rangé par importance)
      if (!cur.list.some((y) => key(y.model) === key(p.name))) cur.list.push({ model: p.name, score: b.score, n: scoreNum(b.score), r });
      by.set(k, cur);
    }
  }
  const tests = [...by.entries()].map(([k, v]) => {
    // Classé seulement si tous les scores sont reconnus et sur la même échelle (tous en %, ou aucun)
    const numeric = v.list.every((y) => y.n !== null) && new Set(v.list.map((y) => y.n!.pct)).size === 1;
    return {
      k,
      name: [...v.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
      list: numeric ? [...v.list].sort((a, b) => b.n!.n - a.n!.n) : v.list,
      numeric,
    };
  });
  const empty = gate(x, scope, tests.length, "Aucune annonce ne revendique de score");
  if (empty) return empty;
  const shared = tests.filter((b) => b.list.length > 1).sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, "fr"));
  const single = tests.filter((b) => b.list.length === 1).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les scores que les annonces de modèles {scope} revendiquent, rangés par test de référence. Deux modèles ne se comparent que sur le même test : en haut, les tests où plusieurs modèles annoncent un score,
        par score décroissant quand tous les scores sont des nombres de même échelle (sinon dans l’ordre des news, sans barre) ; en dessous, ceux où un seul s’est mesuré pour l’instant.
      </p>
      {shared.length ? (
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
          {shared.map((b) => {
            const max = Math.max(...b.list.map((y) => y.n?.n ?? 0));
            return (
              <li key={b.k} className="flex flex-col gap-2 rounded-xl border border-line p-4">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-mono font-semibold text-accent [overflow-wrap:anywhere]">{b.name}</span>
                  <span className="shrink-0 text-xs text-subtle">
                    {plural(b.list.length, "modèle")}
                    {b.numeric ? "" : " · non classés"}
                  </span>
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
                          <span className="block h-1.5 rounded-full bg-accent" style={barStyle(Math.max(0, (100 * (y.n?.n ?? 0)) / max))} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : (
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
        Scores revendiqués par les labos eux-mêmes, pas mesurés par un tiers : les conditions (version du test, nombre d’essais, outils permis) peuvent différer. Le tri est toujours décroissant, or sur quelques
        tests plus bas vaut mieux : vérifie dans l’article.
      </Caution>
      <Coverage x={x} scope={scope} />
    </div>
  );
}
