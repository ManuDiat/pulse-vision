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
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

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

// Montants : nombre (avec milliers séparés), multiplicateur et devise, jamais repris au milieu d'un autre nombre
const AMOUNT = /(?<![\p{L}\p{N},.])(\d{1,3}(?:[   .]\d{3})+(?:,\d+)?|\d+(?:[,.]\d+)?)\s*(milliards?|mds?|millions?|M|Md)?\s*(?:d['’]\s*|de\s+)?(\$|dollars?|€|euros?)(?![\p{L}])/iu;
function amountOf(s: string) {
  const m = AMOUNT.exec(s);
  if (!m) return null;
  const body = m[1];
  const n = /^\d{1,3}(?:[   .]\d{3})+(?:,\d+)?$/.test(body) ? Number(body.replace(/[   .]/g, "").replace(",", ".")) : Number(body.replace(",", "."));
  const mult = /^milliard|^md/i.test(m[2] ?? "") ? 1e9 : /^million|^m$/i.test(m[2] ?? "") ? 1e6 : 1;
  const cur = /\$|dollar/i.test(m[3]) ? "$" : "€";
  return Number.isFinite(n) ? { text: m[0].trim(), value: n * mult, cur } : null;
}
const short = (v: number, cur: string) => (v >= 1e9 ? `${fmt(v / 1e9)} Md${cur}` : v >= 1e6 ? `${fmt(v / 1e6)} M${cur}` : `${fmt(v)} ${cur}`);

// 93. Levées de la semaine : montant, investisseur principal et thème
const RAISE = word("lève|lèvent|levée|levées|tour de table|financement de|série A|série B|série C|série D|seed|amorçage|valorisée|valorisation");
const LEAD_RE = /(?:mené|menée|menés|menées|conduit|conduite|piloté|pilotée)\s+par\s+((?:a16z|[\p{Lu}\d])[\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})|auprès d['’]\s*([\p{Lu}][\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})|auprès de\s+([\p{Lu}][\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})/u;
export function LeveesView({ rows, cats, scope, base }: ViewProps) {
  const list = rows
    .filter((r) => {
      const s = r.title_fr ?? "";
      return RAISE.test(s.replace(/lèvent? le voile/giu, "")) || (amountOf(s) !== null && LEAD_RE.test(s));
    })
    .map((r) => {
      const s = r.title_fr ?? "";
      const a = amountOf(s);
      const lead = LEAD_RE.exec(s);
      return { r, a, lead: lead ? (lead[1] ?? lead[2] ?? lead[3]).trim() : null };
    })
    .sort((x, y) => (y.a?.cur === "$" ? 1 : 0) - (x.a?.cur === "$" ? 1 : 0) || (y.a?.value ?? -1) - (x.a?.value ?? -1) || byImportance(x.r, y.r));
  if (!list.length) return <Empty>Aucune levée de fonds repérée dans les titres {scope}.</Empty>;
  const withAmount = list.filter((x) => x.a);
  const sum = (cur: string) => withAmount.filter((x) => x.a!.cur === cur).reduce((s, x) => s + x.a!.value, 0);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les levées de fonds et valorisations repérées dans les titres {scope} : {plural(list.length, "news")}, dont {withAmount.length} avec un montant. Total des montants cités : {sum("$") ? short(sum("$"), "$") : "0 $"} et {sum("€") ? short(sum("€"), "€") : "0 €"}, sans
        conversion et sans dédoublonner une même levée reprise par plusieurs news. L&apos;investisseur est celui que nomme le titre (« mené par… »), quand il le fait.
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
                <td className="py-2 pr-3 text-right tabular-nums text-fg">{a ? short(a.value, a.cur) : <span className="text-subtle">–</span>}</td>
                <td className="py-2 pr-3 text-muted">{lead ?? <span className="text-subtle">non cité</span>}</td>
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
const CUTS = word("supprime|suppriment|supprimer|supprimera|suppression|suppressions|licencie|licencient|licencier|licenciera|licenciement|licenciements|plan social|coupe|réduit ses effectifs|réduction des effectifs|départs");
const HIRES = word("recrute|recrutent|recruter|recrutera|recrutement|embauche|embauchent|embaucher|embauchera|embauches|crée|créer|création");
const JOBS = /(?<![\p{L}\p{N},.])(\d{1,3}(?:[   .]\d{3})+|\d+)\s*(?:000\s*)?(?:postes|emplois|salariés|employés|personnes|ingénieurs|chercheurs)(?![\p{L}])/iu;
export function EmploisView({ rows, scope, base }: ViewProps) {
  const jobsOf = (s: string) => {
    const m = JOBS.exec(s);
    return m ? Number(m[1].replace(/[   .]/g, "")) : null;
  };
  const isJobs = (s: string) => /(?<![\p{L}])(?:postes?|emplois?|salariés|employés|effectifs|licenci|embauch|recrut)/iu.test(s);
  const cuts = rows.filter((r) => isJobs(r.title_fr ?? "") && CUTS.test(r.title_fr ?? "")).sort(byImportance);
  const cutIds = new Set(cuts.map((r) => r.id));
  const hires = rows.filter((r) => !cutIds.has(r.id) && isJobs(r.title_fr ?? "") && HIRES.test(r.title_fr ?? "")).sort(byImportance);
  if (!cuts.length && !hires.length) return <Empty>Aucune annonce d&apos;embauches ou de suppressions de postes repérée dans les titres {scope}.</Empty>;
  const total = (list: ViewRow[]) => list.reduce((s, r) => s + (jobsOf(r.title_fr ?? "") ?? 0), 0);
  const groups = [
    { name: "Suppressions de postes", list: cuts, n: total(cuts) },
    { name: "Embauches et créations", list: hires, n: total(hires) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les annonces d&apos;emplois repérées dans les titres {scope}, avec le cumul des nombres cités. Une même annonce reprise par plusieurs news peut être comptée plusieurs fois, et le lien avec l&apos;IA est celui qu&apos;établit le titre.
      </p>
      <dl className="m-0 grid grid-cols-2 gap-3">
        {groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-0.5 rounded-xl border border-line p-3">
            <dt className="text-xs text-subtle">{g.name}</dt>
            <dd className="m-0 font-serif text-2xl font-semibold tabular-nums text-fg">{g.n ? g.n.toLocaleString("fr-FR") : "–"}</dd>
            <dd className="m-0 text-xs text-muted">postes cités, dans {plural(g.list.length, "news")}</dd>
          </div>
        ))}
      </dl>
      {groups.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 15).map((r) => {
                const n = jobsOf(r.title_fr ?? "");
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
async function history(supabase: ViewProps["supabase"], theme?: string) {
  return fetchPaged<Lite>((from, to) => {
    let q = supabase.from("clusters").select("id, first_at, category, dossier_id").eq("x_only", false).is("ai_hidden", null).not("first_at", "is", null);
    if (theme) q = q.eq("category", theme);
    return q.order("id").range(from, to);
  }, 60000);
}
const historyNote = (n: number, first: number) =>
  `${plural(n, "news")} depuis le ${new Date(first).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" })}, début de la collecte ; cette vue ne dépend pas de la période choisie.`;

// 99. Plancher mensuel : pour chaque thème, la semaine la moins fournie de chaque mois
export async function PlancherView({ supabase, cats, base }: ViewProps) {
  const { data, error } = await history(supabase, base.theme);
  if (error) return <Empty>L&apos;historique n&apos;a pas pu être lu. Réessaie dans un instant.</Empty>;
  if (!data.length) return <Empty>Aucune news dans l&apos;historique.</Empty>;
  const first = Math.min(...data.map((c) => Date.parse(c.first_at)));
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
  const months = [...new Set(weeks.map((w) => w.slice(0, 7)))];
  const themes = (base.theme ? cats.filter((c) => c.slug === base.theme) : cats).map((c) => c.slug);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème, la semaine complète la moins fournie de chaque mois (semaine rangée dans le mois de son lundi), et son nombre de news : le niveau en dessous duquel le thème ne descend pas. {historyNote(data.length, first)}
      </p>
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
                  const ws = weeks.filter((w) => w.startsWith(m));
                  const vals = ws.map((w) => ({ w, n: counts.get(slug)?.get(w) ?? 0 }));
                  const low = vals.reduce((a, b) => (b.n < a.n ? b : a), vals[0]);
                  return (
                    <td key={m} className="py-2 pr-3 tabular-nums">
                      <span className="text-fg">{low.n}</span> <span className="text-xs text-subtle">{weekLabel(low.w)}</span>
                      {ws.length < 4 && <span className="block text-[10px] text-subtle">sur {plural(ws.length, "semaine")}</span>}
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
  const months = [...new Set(hist.map((c) => monthOf(Date.parse(c.first_at))))].sort();
  if (!months.length) return <Empty>Aucune news dans l&apos;historique.</Empty>;
  const list = topics
    .map((tp) => ({ ...tp, present: months.filter((m) => counts.get(tp.id)?.get(m)).length }))
    .sort((a, b) => b.present - a.present || a.name.localeCompare(b.name, "fr"));
  const max = Math.max(1, ...[...counts.values()].flatMap((g) => [...g.values()]));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Une colonne par mois depuis le début de la collecte, une ligne par sujet suivi ; la case compte les news rattachées au sujet ce mois-là. En haut, les sujets présents le plus de mois. Le mois en cours est incomplet. Cette vue ne dépend pas de la période choisie.
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Sujets suivis par mois, défilable">
        <table className="w-full border-collapse text-sm" style={{ minWidth: `${12 + months.length * 7}rem` }}>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">Sujet</th>
              {months.map((m) => (
                <th key={m} scope="col" className="py-1.5 pr-2 text-center font-medium">
                  {monthLabel(m)}
                </th>
              ))}
              <th scope="col" className="py-1.5 text-right font-medium">Mois présents</th>
            </tr>
          </thead>
          <tbody>
            {list.map((tp) => (
              <tr key={tp.id} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal">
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
  const themes = (base.theme ? cats.filter((c) => c.slug === base.theme) : cats)
    .map((c) => {
      const items = rows.filter((r) => r.category === c.slug);
      const byDossier = new Map<number, number>();
      for (const r of items) if (r.dossier_id != null) byDossier.set(r.dossier_id, (byDossier.get(r.dossier_id) ?? 0) + 1);
      const star = [...byDossier.entries()].sort((a, b) => b[1] - a[1])[0];
      return { c, items, star: star && star[1] >= 2 ? { id: star[0], n: star[1] } : null };
    })
    .filter((x) => x.items.length);
  if (!themes.length) return <Empty>Aucune news classée {scope}.</Empty>;
  const days = [...new Set(rows.map((r) => dayOf(t(r))))].sort();
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème {scope}, le nombre de news par jour : la barre entière avec toutes les news, la partie pleine sans le plus gros dossier du thème. Si la partie pleine reste basse, le thème ne vit que par son dossier vedette.
      </p>
      {themes.map(({ c, items, star }) => {
        const per = days.map((d) => {
          const all = items.filter((r) => dayOf(t(r)) === d);
          return { d, all: all.length, without: all.filter((r) => !star || r.dossier_id !== star.id).length };
        });
        const max = Math.max(1, ...per.map((x) => x.all));
        return (
          <section key={c.slug} className="flex flex-col gap-2">
            <TierTitle note={star ? `vedette : ${dossiers.get(star.id) ?? "dossier sans nom"} (${star.n} news sur ${items.length})` : `${items.length} news, aucun dossier vedette`}>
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
    cohorts.set(w, [...(cohorts.get(w) ?? []), s]);
  }
  const list = [...cohorts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const maxAge = Math.max(...list.map(([w]) => Math.floor((now - Date.parse(`${w}T00:00:00+04:00`)) / (7 * DAY))));
  const ages = Array.from({ length: Math.min(8, maxAge + 1) }, (_, i) => i);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les dossiers regroupés par semaine de naissance (leur première news), et la part encore active à chaque âge : un dossier est actif à l&apos;âge N s&apos;il a reçu une news N semaines ou plus après sa naissance. {plural(span.size, "dossier")} sur l&apos;historique ;
        les cases grises sont des âges pas encore atteints. Cette vue ne dépend pas de la période choisie.
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Cohortes de dossiers, défilable">
        <table className="w-full border-collapse text-sm" style={{ minWidth: `${12 + ages.length * 5}rem` }}>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">Nés la</th>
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
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal text-body">
                    {weekLabel(w)}
                  </th>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-muted">{ds.length}</td>
                  {ages.map((a) => {
                    if (born + a * 7 * DAY > now) return <td key={a} className="p-1"><span className="block rounded bg-line/30 py-1" aria-label="pas encore atteint">&nbsp;</span></td>;
                    const alive = ds.filter((s) => s.last - s.first >= a * 7 * DAY).length;
                    const share = alive / ds.length;
                    return (
                      <td key={a} className="p-1 text-center">
                        <span className="block rounded py-1 tabular-nums text-fg" style={{ background: `rgb(240 188 112 / ${0.06 + share * 0.45})` }}>
                          {Math.round(share * 100)} %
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
  { name: "Journée aux Amériques", note: "16 h à 24 h UTC (20 h à 4 h à Dubaï)", from: 16, to: 24 },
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
        Les news majeures et notables {scope}, rangées selon l&apos;heure où elles sont apparues : pendant le matin asiatique, la journée européenne ou la journée américaine. L&apos;heure dit quand la news est sortie, pas d&apos;où elle vient.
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
const USA = word("États-Unis|Etats-Unis|américain|américaine|américains|américaines|Washington|Maison-Blanche|Maison Blanche|Trump|Congrès|Pentagone|Californie|Silicon Valley");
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
        Par thème {scope}, à gauche les news dont le titre cite la Chine (pays, villes, entreprises chinoises), à droite celles qui citent les États-Unis (pays, institutions). {both.length ? `${plural(both.length, "news")} citent les deux et comptent des deux côtés. ` : ""}Les entreprises américaines ne sont pas comptées comme « États-Unis » : seul le pays l&apos;est.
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
              <span className="tabular-nums text-muted">{l.cn}</span>
              <span className="h-3 rounded-l-full bg-[#FF9F8A]" style={{ width: `${(l.cn / max) * 100}%` }} aria-hidden="true" />
            </span>
            <span className="w-28 truncate text-center text-body sm:w-40" title={l.c.name}>
              {l.c.name}
            </span>
            <span className="flex items-center gap-2">
              <span className="h-3 rounded-r-full bg-[#7FB3FF]" style={{ width: `${(l.us / max) * 100}%` }} aria-hidden="true" />
              <span className="tabular-nums text-muted">{l.us}</span>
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
const EU_LAW = word("AI Act|règlement sur l'IA|règlement européen|Commission européenne|Parlement européen|Bruxelles|RGPD|DMA|DSA|CNIL|Union européenne|UE");
const EU_FIRMS = word("Mistral|Aleph Alpha|DeepL|Helsing|SAP|ASML|Siemens|Synthesia|Hugging Face|Poolside|Black Forest Labs|Photoroom|H Company|Kyutai|Owkin|Pigment|Dust|OVHcloud|Scaleway|Wayve|Stability AI|ElevenLabs|Spotify|Nokia|Ericsson|Schwarz");
const EU_PLACES = word("Europe|européen|européenne|européens|européennes|France|français|française|Allemagne|allemand|allemande|Royaume-Uni|britannique|Italie|Espagne|Pays-Bas|Suède|Suisse|Paris|Berlin|Londres|Munich");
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
        Les news {scope} dont le titre cite l&apos;Europe, un pays européen, une institution de l&apos;Union ou une entreprise européenne de l&apos;IA : {plural(eu.length, "news")}. Chaque news n&apos;apparaît qu&apos;une fois, dans la première rubrique qui lui correspond.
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
