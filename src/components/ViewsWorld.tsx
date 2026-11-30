/**
 * Vues du lot 11 : l'argent, les tendances lentes et le monde (galerie 4). Composants serveur. Repérage dans les
 * titres français ; les tendances lentes lisent tout l'historique collecté (dates de première apparition).
 * Heures et jours de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { dayLabel, dayOf, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow, themesOf } from "@/lib/viewdata";

const DAY = 24 * 3600_000;
const TZ = "Asia/Dubai";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Non classé";
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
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
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const monthOf = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
/** Lundi de la semaine (jour de Dubaï) */
const weekOf = (ms: number) => {
  const d = dayOf(ms);
  const wd = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
  return dayOf(Date.parse(`${d}T12:00:00Z`) - wd * DAY);
};
const weekLabel = (w: string) => `sem. du ${new Date(`${w}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;

// Espaces insécables et fines ramenées à une espace simple avant toute lecture de nombre
const norm = (s: string) => s.replace(/[   ]/g, " ");
// Montants : nombre (avec milliers séparés), multiplicateur et devise, jamais repris au milieu d'un autre nombre
const AMOUNT = /(?<![\p{L}\p{N},.])(\d{1,3}(?:[ .]\d{3})+(?:,\d+)?|\d+(?:[,.]\d+)?)\s*(milliards?|mds?|millions?|M|Md)?\s*(?:d['’]\s*|de\s+)?(\$|dollars?(?:\s+(?:canadiens|australiens|singapouriens|de Hong Kong|taïwanais|néo-zélandais))?|€|euros?)(?![\p{L}])/giu;
export type Amount = { text: string; value: number; cur: string; index: number };
export function amountsOf(raw: string): Amount[] {
  const s = norm(raw);
  const out: Amount[] = [];
  for (const m of s.matchAll(AMOUNT)) {
    const body = m[1];
    const n = /^\d{1,3}(?:[ .]\d{3})+(?:,\d+)?$/.test(body) ? Number(body.replace(/[ .]/g, "").replace(",", ".")) : Number(body.replace(",", "."));
    const mult = /^milliard|^md/i.test(m[2] ?? "") ? 1e9 : /^million|^m$/i.test(m[2] ?? "") ? 1e6 : 1;
    // Dollars non américains : gardés à part, hors des cumuls en $
    const cur = /\s/.test(m[3]) ? "autre" : /\$|dollar/i.test(m[3]) ? "$" : "€";
    if (Number.isFinite(n)) out.push({ text: m[0].trim(), value: n * mult, cur, index: m.index ?? 0 });
  }
  return out;
}
/** Le montant levé : le premier montant qui ne suit pas « valorisée à » ou « valorisation de » */
// « valorisation estimée à », « valorisée cette fois à » : jusqu'à trois mots entre le mot et le montant
export const raisedOf = (s: string) =>
  amountsOf(s).find((a) => !/valoris[\p{L}]*(?:\s+[\p{L}'’]+){0,3}\s+(?:à|de|d['’])?\s*(?:plus de\s+|près de\s+)?$/iu.test(norm(s).slice(Math.max(0, a.index - 60), a.index))) ?? null;
export const short = (v: number, cur: string) => (v >= 1e9 ? `${fmt(v / 1e9)} Md${cur}` : v >= 1e6 ? `${fmt(v / 1e6)} M${cur}` : `${fmt(v)} ${cur}`);

// 93. Levées de la semaine : montant, investisseur principal et thème
export const RAISE = word("lève|lèvent|levée|levées|tour de table|boucle un tour|tour de financement|financement de|série A|série B|série C|série D|seed|amorçage");
// Faux amis : « lève le voile », « levée des restrictions », valorisation sans montant
export const NOT_RAISE = /lèv(?:e|ent) le voile|levée (?:des|de la|de l['’]|du) (?:restrictions?|sanctions?|interdiction|embargo|suspension|doute|voile|secret|immunité)/giu;
export const VALUATION = word("valorisée|valorisé|valorisation");
export const LEAD_RE = /(?:mené|menée|menés|menées|conduit|conduite|piloté|pilotée)\s+par\s+((?:a16z|[\p{Lu}\d])[\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})|auprès d['’]\s*([\p{Lu}][\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})|auprès de\s+([\p{Lu}][\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})/u;
export function LeveesView({ rows, cats, scope, base }: ViewProps) {
  const list = rows
    .filter((r) => {
      const s = r.title_fr ?? "";
      const a = amountsOf(s).length > 0;
      return RAISE.test(s.replace(NOT_RAISE, "")) || (a && VALUATION.test(s)) || (a && LEAD_RE.test(s));
    })
    .map((r) => {
      const s = r.title_fr ?? "";
      const a = raisedOf(s);
      const lead = LEAD_RE.exec(s);
      return { r, a, lead: lead ? (lead[1] ?? lead[2] ?? lead[3]).trim() : null };
    })
    .sort((x, y) => (y.a?.value ?? -1) - (x.a?.value ?? -1) || byImportance(x.r, y.r));
  if (!list.length) return <Empty>Aucune levée de fonds repérée dans les titres {scope}.</Empty>;
  const withAmount = list.filter((x) => x.a);
  const sum = (cur: string) => withAmount.filter((x) => x.a!.cur === cur).reduce((s, x) => s + x.a!.value, 0);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les levées de fonds et valorisations repérées dans les titres {scope} : {plural(list.length, "news")}, dont {withAmount.length} avec un montant. Total des montants levés repérés : {sum("$") ? short(sum("$"), "$") : "0 $"} et {sum("€") ? short(sum("€"), "€") : "0 €"} (les
        valorisations ne sont pas comptées comme levées ; les autres dollars sont laissés hors total), sans conversion et sans dédoublonner une même levée reprise par plusieurs news. Le classement suit le
        montant sans conversion. L&apos;investisseur est celui que nomme le titre (« mené par… », « auprès de… »), quand il le fait.
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Levées de fonds, défilable">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <caption className="sr-only">Levées de fonds {scope}</caption>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">News</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Montant</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">Investisseur cité</th>
              <th scope="col" className="py-1.5 font-medium">Thème</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 40).map(({ r, a, lead }) => (
              <tr key={r.id} className="border-t border-line align-baseline">
                <td className="py-2 pr-3">
                  <Link href={loupe(base, r.id)} className="text-body hover:text-fg">
                    {title(r)}
                  </Link>
                </td>
                <td className="py-2 pr-3 text-right tabular-nums text-fg">{a ? (a.cur === "autre" ? a.text : short(a.value, a.cur)) : <span className="text-subtle">–</span>}</td>
                <td className="py-2 pr-3 text-muted">{lead ?? <span className="text-subtle">non repéré</span>}</td>
                <td className="py-2 text-muted">
                  <span className="inline-flex items-baseline gap-1.5">
                    <Dot slug={r.category} />
                    {themeName(cats, r.category)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <More shown={40} total={list.length} />
    </div>
  );
}

// 96. Emplois : embauches et suppressions de postes liées à l'IA, avec les nombres cités
const CUTS = word("supprime|suppriment|supprimer|supprimera|supprimé|supprimés|suppression|suppressions|licencie|licencient|licencier|licenciera|licencié|licenciés|licenciement|licenciements|plan social|coupe|réduit ses effectifs|réduction des effectifs|départs");
const HIRES = word("recrute|recrutent|recruter|recrutera|recrutement|embauche|embauchent|embaucher|embauchera|embauches|crée|créer|création|créera");
const JOB_WORD = "postes?|emplois?|salariés|employés|personnes|ingénieurs|chercheurs";
const JOBS = new RegExp(`(?<![\\p{L}\\p{N},.])(\\d{1,3}(?:[ .]\\d{3})+|\\d+)\\s*(?:${JOB_WORD})(?![\\p{L}])`, "iu");
const NEGATED = /\b(?:ne|n['’])\s*\S+\s+(?:aucun|pas|plus)\b|\bsans (?:suppression|licenciement)/iu;
export function EmploisView({ rows, scope, base }: ViewProps) {
  const jobsOf = (raw: string) => {
    const m = JOBS.exec(norm(raw));
    return m ? Number(m[1].replace(/[ .]/g, "")) : null;
  };
  const isJobs = (s: string) => /(?<![\p{L}])(?:postes?|emplois?|salariés|employés|effectifs|ingénieurs|licenci\p{L}*|embauch\p{L}*|recrut\p{L}*)(?![\p{L}])/iu.test(s);
  const s0 = (r: ViewRow) => r.title_fr ?? "";
  const pool = rows.filter((r) => isJobs(s0(r)) && !NEGATED.test(s0(r)));
  const cuts = pool.filter((r) => CUTS.test(s0(r))).sort(byImportance);
  const cutIds = new Set(cuts.map((r) => r.id));
  const hires = pool.filter((r) => !cutIds.has(r.id) && HIRES.test(s0(r))).sort(byImportance);
  // Titre qui annonce à la fois des créations et des suppressions : listé, mais son nombre reste hors cumul
  const mixed = new Set(cuts.filter((r) => HIRES.test(s0(r))).map((r) => r.id));
  if (!cuts.length && !hires.length) return <Empty>Aucune annonce d&apos;embauches ou de suppressions de postes repérée dans les titres {scope}.</Empty>;
  const counted = (r: ViewRow) => (mixed.has(r.id) ? null : jobsOf(s0(r)));
  const total = (list: ViewRow[]) => list.reduce((s, r) => s + (counted(r) ?? 0), 0);
  const numbered = (list: ViewRow[]) => list.filter((r) => counted(r) !== null).length;
  const groups = [
    { name: "Suppressions de postes", list: cuts, n: total(cuts), k: numbered(cuts) },
    { name: "Embauches et créations", list: hires, n: total(hires), k: numbered(hires) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les annonces d&apos;emplois repérées dans les titres {scope}, avec le cumul des nombres cités. Une même annonce reprise par plusieurs news peut être comptée plusieurs fois, et le lien avec l&apos;IA est celui qu&apos;établit le titre. Un titre qui annonce à la fois des créations et des suppressions est rangé dans les suppressions, sans nombre cumulé ; les titres à la forme négative sont écartés.
      </p>
      <dl className="m-0 grid grid-cols-2 gap-3">
        {groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-0.5 rounded-xl border border-line p-3">
            <dt className="text-xs text-subtle">{g.name}</dt>
            <dd className="m-0 font-serif text-2xl font-semibold tabular-nums text-fg">{g.n ? g.n.toLocaleString("fr-FR") : "–"}</dd>
            <dd className="m-0 text-xs text-muted">{g.k ? `postes cités dans ${plural(g.k, "titre")} chiffré${g.k > 1 ? "s" : ""}` : "aucun titre chiffré"}, sur {plural(g.list.length, "news")}</dd>
          </div>
        ))}
      </dl>
      {groups.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 15).map((r) => {
                const n = counted(r);
                return <NewsLine key={r.id} r={r} base={base} note={n ? `${n.toLocaleString("fr-FR")} postes` : undefined} />;
              })}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
          )}
          <More shown={15} total={g.list.length} />
        </section>
      ))}
    </div>
  );
}

/** Tout l'historique collecté (première apparition, thème, dossier), sans les news masquées ni les posts X seuls */
type Lite = { id: number; first_at: string; category: string | null; dossier_id: number | null };
const HISTORY_MAX = 60000;
async function history(supabase: ViewProps["supabase"]) {
  return fetchPaged<Lite>(
    (from, to) => supabase.from("clusters").select("id, first_at, category, dossier_id").eq("x_only", false).is("ai_hidden", null).not("first_at", "is", null).order("id").range(from, to),
    HISTORY_MAX,
  );
}
const Capped = ({ n }: { n: number }) =>
  n >= HISTORY_MAX ? <p className="m-0 text-xs text-accent">Historique lu jusqu&apos;à {HISTORY_MAX.toLocaleString("fr-FR")} news : les plus récentes peuvent manquer.</p> : null;
const historyNote = (n: number, first: number) =>
  `${plural(n, "news")} depuis le ${new Date(first).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" })}, date de la plus ancienne news observée ; cette vue ne dépend pas de la période choisie.`;

// 99. Plancher mensuel : pour chaque thème, la semaine la moins fournie de chaque mois
export async function PlancherView({ supabase, cats, base }: ViewProps) {
  const { data: all, error } = await history(supabase);
  if (error) return <Empty>L&apos;historique n&apos;a pas pu être lu. Réessaie dans un instant.</Empty>;
  if (!all.length) return <Empty>Aucune news dans l&apos;historique.</Empty>;
  // Le début de la collecte se lit sur toutes les news, même quand un thème est choisi
  const first = all.reduce((m, c) => Math.min(m, Date.parse(c.first_at)), Infinity);
  const data = base.theme ? all.filter((c) => themesOf(base).includes(c.category ?? "")) : all;
  const thisWeek = weekOf(Date.now());
  const firstWeek = weekOf(first);
  // Semaines complètes seulement : ni la première (collecte commencée en cours de semaine) ni la semaine en cours
  const counts = new Map<string, Map<string, number>>();
  for (const c of data) {
    const w = weekOf(Date.parse(c.first_at));
    if (w === thisWeek || w === firstWeek) continue;
    const k = c.category ?? "";
    const m = counts.get(k) ?? new Map<string, number>();
    m.set(w, (m.get(w) ?? 0) + 1);
    counts.set(k, m);
  }
  const weeks: string[] = [];
  for (let ms = Date.parse(`${firstWeek}T12:00:00Z`) + 7 * DAY; weekOf(ms) < thisWeek; ms += 7 * DAY) weeks.push(weekOf(ms));
  if (!weeks.length) {
    const end = new Date(Date.parse(`${firstWeek}T12:00:00Z`) + 13 * DAY).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    return <Empty>Il faut au moins une semaine complète de collecte (du lundi au dimanche) : la première se termine le {end}.</Empty>;
  }
  const byMonth = new Map<string, string[]>();
  for (const w of weeks) {
    const l = byMonth.get(w.slice(0, 7));
    if (l) l.push(w);
    else byMonth.set(w.slice(0, 7), [w]);
  }
  const months = [...byMonth.keys()];
  const themes = (base.theme ? cats.filter((c) => themesOf(base).includes(c.slug)) : cats).map((c) => c.slug);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème, la semaine complète la moins fournie de chaque mois (semaine rangée dans le mois de son lundi), et son nombre de news : le plus bas observé jusqu&apos;ici, pas une garantie pour la suite. {historyNote(all.length, first)}
      </p>
      <Capped n={all.length} />
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Plancher mensuel par thème, défilable">
        <table className="w-full border-collapse text-sm" style={{ minWidth: `${12 + months.length * 9}rem` }}>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">Thème</th>
              {months.map((m) => (
                <th key={m} scope="col" className="py-1.5 pr-3 font-medium">
                  {monthLabel(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {themes.map((slug) => (
              <tr key={slug} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-body">
                  <span className="inline-flex items-baseline gap-1.5">
                    <Dot slug={slug} />
                    {themeName(cats, slug)}
                  </span>
                </th>
                {months.map((m) => {
                  const ws = byMonth.get(m) ?? [];
                  const vals = ws.map((w) => ({ w, n: counts.get(slug)?.get(w) ?? 0 }));
                  const low = vals.reduce((a, b) => (b.n < a.n ? b : a), vals[0]);
                  return (
                    <td key={m} className="py-2 pr-3 tabular-nums">
                      <span className="text-fg">{low.n}</span> <span className="text-xs text-subtle">{weekLabel(low.w)}</span>
                      <span className="block text-[10px] text-subtle">sur {plural(ws.length, "semaine")}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// 100. Sujets persistants : une colonne par mois, et les sujets suivis présents mois après mois
export async function PersistantsView({ supabase }: ViewProps) {
  const { data: topics, error } = await fetchPaged<{ id: number; slug: string; name: string }>((from, to) => supabase.from("topics").select("id, slug, name").order("name").order("id").range(from, to));
  if (error) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  if (!topics.length) return <Empty>Tu ne suis encore aucun sujet : crée-en dans Réglages.</Empty>;
  const { data: hist, error: e2 } = await history(supabase);
  if (e2) return <Empty>L&apos;historique n&apos;a pas pu être lu. Réessaie dans un instant.</Empty>;
  if (!hist.length) return <Empty>Aucune news dans l&apos;historique.</Empty>;
  const monthOfCluster = new Map(hist.map((c) => [c.id, monthOf(Date.parse(c.first_at))]));
  const counts = new Map<number, Map<string, number>>();
  for (const part of chunks(topics.map((tp) => tp.id), 100)) {
    const { data, error: e3 } = await fetchPaged<{ cluster_id: number; topic_id: number }>(
      (from, to) => supabase.from("cluster_topics").select("cluster_id, topic_id").in("topic_id", part).order("cluster_id").order("topic_id").range(from, to),
      60000,
    );
    if (e3) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
    for (const row of data) {
      const m = monthOfCluster.get(row.cluster_id);
      if (!m) continue;
      const g = counts.get(row.topic_id) ?? new Map<string, number>();
      g.set(m, (g.get(m) ?? 0) + 1);
      counts.set(row.topic_id, g);
    }
  }
  // Tous les mois calendaires, du premier mois collecté au mois en cours (un mois vide compte aussi)
  const firstMonth = monthOf(hist.reduce((m, c) => Math.min(m, Date.parse(c.first_at)), Infinity));
  const months: string[] = [];
  for (let m = firstMonth, now = monthOf(Date.now()); m <= now; ) {
    months.push(m);
    const [y, mo] = m.split("-").map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
  }
  const list = topics
    .map((tp) => ({ ...tp, present: months.filter((m) => counts.get(tp.id)?.get(m)).length }))
    .sort((a, b) => b.present - a.present || a.name.localeCompare(b.name, "fr"));
  const max = Math.max(1, ...[...counts.values()].flatMap((g) => [...g.values()]));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Une colonne par mois depuis le début de la collecte, une ligne par sujet suivi ; la case compte les news rattachées au sujet ce mois-là. En haut, les sujets qui ont au moins une news le plus de mois. Le premier mois (début de la collecte) et le mois en cours sont incomplets. Cette vue ne dépend pas de la période choisie.
      </p>
      <Capped n={hist.length} />
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Sujets suivis par mois, défilable">
        <table className="w-full border-collapse text-sm" style={{ minWidth: `${12 + months.length * 7}rem` }}>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="sticky left-0 bg-bg py-1.5 pr-3 font-medium">Sujet</th>
              {months.map((m) => (
                <th key={m} scope="col" className="py-1.5 pr-2 text-center font-medium">
                  {monthLabel(m)}
                </th>
              ))}
              <th scope="col" className="py-1.5 text-right font-medium">Mois avec news</th>
            </tr>
          </thead>
          <tbody>
            {list.map((tp) => (
              <tr key={tp.id} className="border-t border-line">
                <th scope="row" className="sticky left-0 bg-bg py-1.5 pr-3 text-left font-normal">
                  <Link href={`/fil?sujet=${encodeURIComponent(tp.slug)}`} className="text-body hover:text-fg">
                    {tp.name}
                  </Link>
                </th>
                {months.map((m) => {
                  const n = counts.get(tp.id)?.get(m) ?? 0;
                  return (
                    <td key={m} className="p-1 text-center">
                      <span className={`block rounded py-1 tabular-nums ${n ? "text-fg" : "text-subtle"}`} style={n ? { background: `rgb(240 188 112 / ${0.08 + (n / max) * 0.4})` } : undefined}>
                        {n}
                      </span>
                    </td>
                  );
                })}
                <td className="py-1.5 text-right tabular-nums text-muted">
                  {tp.present} / {months.length}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// 102. Courbe sans vedette : le volume d'un thème jour par jour, avec et sans son plus gros dossier
export function SansVedetteView({ rows, dossiers, cats, scope, base }: ViewProps) {
  const themes = (base.theme ? cats.filter((c) => themesOf(base).includes(c.slug)) : cats)
    .map((c) => {
      const items = rows.filter((r) => r.category === c.slug);
      const byDossier = new Map<number, number>();
      for (const r of items) if (r.dossier_id != null) byDossier.set(r.dossier_id, (byDossier.get(r.dossier_id) ?? 0) + 1);
      const star = [...byDossier.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      return { c, items, star: star && star[1] >= 2 ? { id: star[0], n: star[1] } : null };
    })
    .filter((x) => x.items.length);
  if (!themes.length) return <Empty>Aucune news classée {scope}.</Empty>;
  // Tous les jours de la période, y compris ceux sans news
  const seen = rows.map((r) => dayOf(t(r))).sort();
  const days: string[] = [];
  for (let ms = Date.parse(`${seen[0]}T12:00:00Z`); dayOf(ms) <= seen[seen.length - 1]; ms += DAY) days.push(dayOf(ms));
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème {scope}, le nombre de news par jour : la barre entière avec toutes les news, la partie pleine sans le plus gros dossier du thème. La part du dossier vedette dans le thème est donnée à côté de son nom ; chaque thème a sa propre échelle.
      </p>
      {themes.map(({ c, items, star }) => {
        const allBy = new Map<string, number>();
        const withoutBy = new Map<string, number>();
        for (const r of items) {
          const d = dayOf(t(r));
          allBy.set(d, (allBy.get(d) ?? 0) + 1);
          if (!star || r.dossier_id !== star.id) withoutBy.set(d, (withoutBy.get(d) ?? 0) + 1);
        }
        const per = days.map((d) => ({ d, all: allBy.get(d) ?? 0, without: withoutBy.get(d) ?? 0 }));
        const max = Math.max(1, ...per.map((x) => x.all));
        return (
          <section key={c.slug} className="flex flex-col gap-2">
            <TierTitle note={star ? `vedette : ${dossiers.get(star.id) ?? "dossier sans nom"} (${star.n} news sur ${items.length}, ${Math.round((star.n / items.length) * 100)} %)` : `${items.length} news, aucun dossier vedette`}>
              <span style={{ color: colorOf(c.slug) }}>{c.name}</span>
            </TierTitle>
            <ul className="m-0 flex list-none items-end gap-1 p-0" style={{ height: 96 }}>
              {per.map((x) => (
                <li key={x.d} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                  <span className="relative w-full rounded-t" style={{ height: `${(x.all / max) * 72}px`, background: `color-mix(in srgb, ${colorOf(c.slug)} 25%, transparent)` }} aria-hidden="true">
                    <span className="absolute inset-x-0 bottom-0 rounded-t" style={{ height: x.all ? `${(x.without / x.all) * 100}%` : 0, background: colorOf(c.slug) }} />
                  </span>
                  <span className="truncate text-[10px] text-subtle" aria-hidden="true">
                    {dayLabel(x.d)}
                  </span>
                  <span className="sr-only">
                    {dayLabel(x.d)} : {x.all} news, {x.without} sans le dossier vedette
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// 103. Cohortes de dossiers : les dossiers nés la même semaine, et la part encore active à chaque âge
export async function CohortesView({ supabase }: ViewProps) {
  const { data, error } = await history(supabase);
  if (error) return <Empty>L&apos;historique n&apos;a pas pu être lu. Réessaie dans un instant.</Empty>;
  const span = new Map<number, { first: number; last: number }>();
  for (const c of data) {
    if (c.dossier_id == null) continue;
    const ms = Date.parse(c.first_at);
    const s = span.get(c.dossier_id);
    if (!s) span.set(c.dossier_id, { first: ms, last: ms });
    else {
      s.first = Math.min(s.first, ms);
      s.last = Math.max(s.last, ms);
    }
  }
  if (!span.size) return <Empty>Aucun dossier dans l&apos;historique.</Empty>;
  const now = Date.now();
  const cohorts = new Map<string, { first: number; last: number }[]>();
  for (const s of span.values()) {
    const w = weekOf(s.first);
    const l = cohorts.get(w);
    if (l) l.push(s);
    else cohorts.set(w, [s]);
  }
  const list = [...cohorts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const maxAge = Math.max(...list.map(([w]) => Math.floor((now - Date.parse(`${w}T00:00:00+04:00`)) / (7 * DAY))));
  const ages = Array.from({ length: Math.min(8, maxAge + 1) }, (_, i) => i);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les dossiers regroupés par semaine de naissance (leur première news), et la part encore active à chaque âge : pour chaque âge N, la part des dossiers dont la dernière news est arrivée au moins N semaines après la première, parmi ceux qui ont déjà N semaines (leur nombre suit le pourcentage). Un dossier
        peut compter sans avoir eu de news chaque semaine. {plural(span.size, "dossier")} sur l&apos;historique ; les cases grises sont des âges que personne dans la cohorte n&apos;a encore atteints. Cette vue ne dépend pas de la période choisie.
      </p>
      <Capped n={data.length} />
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Cohortes de dossiers, défilable">
        <table className="w-full border-collapse text-sm" style={{ minWidth: `${12 + ages.length * 5}rem` }}>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="sticky left-0 bg-bg py-1.5 pr-3 font-medium">Naissance</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Dossiers</th>
              {ages.map((a) => (
                <th key={a} scope="col" className="py-1.5 pr-1 text-center font-medium">
                  {a === 0 ? "naissance" : `${a} sem.`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map(([w, ds]) => {
              const born = Date.parse(`${w}T00:00:00+04:00`);
              return (
                <tr key={w} className="border-t border-line">
                  <th scope="row" className="sticky left-0 bg-bg py-1.5 pr-3 text-left font-normal text-body">
                    {weekLabel(w)}
                  </th>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-muted">{ds.length}</td>
                  {ages.map((a) => {
                    // Seuls les dossiers qui ont déjà cet âge entrent dans le calcul
                    const old = born + a * 7 * DAY > now ? [] : ds.filter((s) => s.first + a * 7 * DAY <= now);
                    if (!old.length)
                      return (
                        <td key={a} className="p-1">
                          <span className="block rounded bg-line/30 py-1" aria-hidden="true">&nbsp;</span>
                          <span className="sr-only">âge pas encore atteint</span>
                        </td>
                      );
                    const alive = old.filter((s) => s.last - s.first >= a * 7 * DAY).length;
                    const share = alive / old.length;
                    return (
                      <td key={a} className="p-1 text-center">
                        <span className="block rounded py-1 tabular-nums text-fg" style={{ background: `rgb(240 188 112 / ${0.06 + share * 0.45})` }}>
                          {Math.round(share * 100)} %<span className="block text-[10px] text-muted">sur {old.length}</span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// 117. Fuseaux du monde : chaque grosse news sur la bande horaire où elle est apparue
const BANDS = [
  { name: "Matin en Asie", note: "0 h à 8 h UTC (4 h à 12 h à Dubaï)", from: 0, to: 8 },
  { name: "Journée en Europe", note: "8 h à 16 h UTC (12 h à 20 h à Dubaï)", from: 8, to: 16 },
  { name: "Journée aux Amériques", note: "16 h à 24 h UTC (20 h à 4 h du matin suivant à Dubaï)", from: 16, to: 24 },
];
export function FuseauxView({ rows, scope, base }: ViewProps) {
  const big = rows.filter((r) => r.m !== "mineure").sort(byImportance);
  if (!big.length) return <Empty>Aucune news majeure ou notable {scope}.</Empty>;
  const groups = BANDS.map((b) => ({ ...b, list: big.filter((r) => {
    const h = new Date(t(r)).getUTCHours();
    return h >= b.from && h < b.to;
  }) }));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les news majeures et notables {scope}, rangées selon l&apos;heure de leur première apparition (publication, sinon repérage) : pendant le matin asiatique, la journée européenne ou la journée américaine. L&apos;heure dit quand la news est apparue, pas d&apos;où elle vient.
      </p>
      <div className="flex h-3 overflow-hidden rounded-full" aria-hidden="true">
        {groups.map((g, i) => (
          <span key={g.name} className="h-full" style={{ width: `${(g.list.length / big.length) * 100}%`, background: ["#7FB3FF", "#F0BC70", "#FF9F8A"][i] }} />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        {groups.map((g) => (
          <section key={g.name} className="flex min-w-0 flex-col">
            <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
            <p className="m-0 pb-1 text-xs text-subtle">{g.note}</p>
            {g.list.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {g.list.slice(0, 10).map((r) => (
                  <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
                ))}
              </ul>
            ) : (
              <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
            )}
            <More shown={10} total={g.list.length} />
          </section>
        ))}
      </div>
    </div>
  );
}

// 118. Chine et États-Unis : une balance par thème
const CHINA = word("Chine|chinois|chinoise|chinoises|Pékin|Beijing|Shanghai|Shenzhen|Hong Kong|DeepSeek|Qwen|Alibaba|Baidu|Tencent|ByteDance|Huawei|Moonshot|Kimi|Zhipu|MiniMax|Xi Jinping");
const USA = word("États-Unis|Etats-Unis|USA|américain|américaine|américains|américaines|Washington|Maison-Blanche|Maison Blanche|Trump|Congrès américain|Sénat américain|Pentagone|Californie|Silicon Valley|OpenAI|Anthropic|Google|DeepMind|Meta|Microsoft|Nvidia|Apple|Amazon|xAI|Tesla|IBM|Intel|AMD|Oracle|Perplexity");
export function ChineUsaView({ rows, cats, scope, base }: ViewProps) {
  const tagged = rows.map((r) => ({ r, cn: CHINA.test(r.title_fr ?? ""), us: USA.test(r.title_fr ?? "") })).filter((x) => x.cn || x.us);
  if (!tagged.length) return <Empty>Aucune news {scope} ne cite la Chine ou les États-Unis dans son titre.</Empty>;
  const both = tagged.filter((x) => x.cn && x.us);
  const lines = cats
    .map((c) => {
      const items = tagged.filter((x) => x.r.category === c.slug);
      return { c, cn: items.filter((x) => x.cn).length, us: items.filter((x) => x.us).length };
    })
    .filter((l) => l.cn || l.us);
  const max = Math.max(1, ...lines.flatMap((l) => [l.cn, l.us]));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Par thème {scope}, à gauche les news dont le titre cite la Chine, à droite celles qui citent les États-Unis : dans les deux cas le pays, ses villes ou institutions, et ses grandes entreprises de l&apos;IA. {both.length ? `${plural(both.length, "news")} citent les deux et comptent des deux côtés.` : ""}
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        <li className="grid grid-cols-[1fr_auto_1fr] gap-3 text-xs text-subtle" aria-hidden="true">
          <span className="text-right">Chine</span>
          <span className="w-28 text-center sm:w-40">Thème</span>
          <span>États-Unis</span>
        </li>
        {lines.map((l) => (
          <li key={l.c.slug} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm">
            <span className="flex items-center justify-end gap-2">
              <span className="tabular-nums text-muted" aria-hidden="true">{l.cn}</span>
              <span className="h-3 rounded-l-full bg-[#FF9F8A]" style={{ width: `${(l.cn / max) * 100}%` }} aria-hidden="true" />
            </span>
            <span className="w-28 truncate text-center text-body sm:w-40" title={l.c.name} aria-hidden="true">
              {l.c.name}
            </span>
            <span className="flex items-center gap-2">
              <span className="h-3 rounded-r-full bg-[#7FB3FF]" style={{ width: `${(l.us / max) * 100}%` }} aria-hidden="true" />
              <span className="tabular-nums text-muted" aria-hidden="true">{l.us}</span>
            </span>
            <span className="sr-only">
              {l.c.name} : {l.cn} news citent la Chine, {l.us} les États-Unis
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { name: "Les plus importantes côté Chine", list: tagged.filter((x) => x.cn).map((x) => x.r) },
          { name: "Les plus importantes côté États-Unis", list: tagged.filter((x) => x.us).map((x) => x.r) },
        ].map((g) => (
          <section key={g.name} className="flex min-w-0 flex-col">
            <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list
                .sort(byImportance)
                .slice(0, 6)
                .map((r) => (
                  <NewsLine key={r.id} r={r} base={base} />
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

// 119. L'Europe de l'IA : lois, entreprises et recherche européennes
const EU_LAW = word("AI Act|règlement sur l['’]IA|règlement européen|Commission européenne|Parlement européen|Conseil européen|RGPD|DMA|DSA|CNIL|Union européenne|UE");
const EU_FIRMS = word("Mistral|Aleph Alpha|DeepL|Helsing|SAP|ASML|Siemens|Synthesia|Hugging Face|Poolside|Black Forest Labs|Photoroom|H Company|Kyutai|Owkin|Pigment|Dust|OVHcloud|Scaleway|Wayve|Stability AI|ElevenLabs|Spotify|Nokia|Ericsson|Schwarz");
const EU_PLACES = word("Europe|européen|européenne|européens|européennes|France|française|françaises|Allemagne|allemand|allemande|allemands|allemandes|Royaume-Uni|britannique|britanniques|Italie|italien|italienne|Espagne|espagnol|espagnole|Pays-Bas|néerlandais|Suède|suédois|Suisse|suisse|Pologne|polonais|polonaise|Paris|Berlin|Londres|Munich|Bruxelles");
export function EuropeView({ rows, scope, base }: ViewProps) {
  const s = (r: ViewRow) => r.title_fr ?? "";
  const eu = rows.filter((r) => EU_LAW.test(s(r)) || EU_FIRMS.test(s(r)) || EU_PLACES.test(s(r))).sort(byImportance);
  if (!eu.length) return <Empty>Aucune news européenne repérée dans les titres {scope}.</Empty>;
  const used = new Set<number>();
  const take = (f: (r: ViewRow) => boolean) => eu.filter((r) => !used.has(r.id) && f(r) && used.add(r.id));
  const groups = [
    { name: "Lois et institutions", list: take((r) => EU_LAW.test(s(r))) },
    { name: "Entreprises européennes", list: take((r) => EU_FIRMS.test(s(r))) },
    { name: "Recherche", list: take((r) => r.category === "recherche" || r.kind === "etude") },
    { name: "Autres news européennes", list: take(() => true) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les news {scope} dont le titre cite l&apos;Europe, un pays européen, une institution de l&apos;Union ou une entreprise européenne de l&apos;IA : {plural(eu.length, "news")}. Chaque news n&apos;apparaît qu&apos;une fois, dans la première rubrique qui lui correspond (lois, puis entreprises, puis recherche) : les effectifs des rubriques dépendent de cet ordre.
      </p>
      {groups.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 10).map((r) => (
                <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
          )}
          <More shown={10} total={g.list.length} />
        </section>
      ))}
    </div>
  );
}
