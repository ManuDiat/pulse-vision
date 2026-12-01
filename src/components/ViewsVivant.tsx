/**
 * Vues « site vivant » (maquettes V12, V13, V19, V20, V23 du 01/12) : lectures côté serveur, affichage et
 * interactions dans ViewsVivantClient.tsx. Rien n'est écrit en base ici ; « Une à la fois » enregistre ses
 * votes par l'action existante setFeedbackState (la même que les boutons Plus / Moins comme ça).
 */
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { loadQuestions } from "@/lib/questions";
import { loadSignals } from "@/lib/signals";
import { byPriority } from "@/lib/tiers";
import { halfLifeFor } from "@/lib/priority";
import { mostlyNonLatin } from "@/lib/script";
import { VIEW_PERIODS, topByAffair, viewHref, type ViewPeriod, type ViewRow } from "@/lib/viewdata";
import { loadItems, loadUne, mediaName, type BancRow, type Inconnue, type Poster, type VItem } from "@/lib/vivant";
import { BancTri, EcranAmbiant, Inconnues, LaUne, UneALaFois } from "./ViewsVivantClient";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const hoursOf = (periode: string | undefined) => (VIEW_PERIODS[periode as ViewPeriod] ?? VIEW_PERIODS["24h"])[1];

// V12. La Une : une édition par photo du classement, rouvrable avec sa hiérarchie d'origine
export async function LaUneView({ supabase, cats, base, readLang }: ViewProps) {
  const { data, error } = await loadUne(supabase, readLang, cats, base);
  if (error || !data) return <Failed />;
  if (!data.editions.some((e) => e.ids.length)) return <Empty>Aucune édition bouclée ces dernières heures : une photo du classement est prise à chaque collecte.</Empty>;
  return <LaUne data={data} />;
}

// V13. Une à la fois : les news pas encore jugées, une par une, pour voter Plus ou Moins comme ça
const LOT = 15;
export async function UneALaFoisView({ supabase, rows, cats, base, readLang, scope }: ViewProps) {
  const todo = topByAffair(
    rows.filter((r) => r.verdict == null),
    LOT + 10,
    byPriority,
  ).map((x) => x.r);
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const [{ items, error }, plus, moins] = await Promise.all([
    loadItems(supabase, todo.map((r) => r.id), readLang, cats, base),
    supabase.from("clusters").select("id", { count: "exact", head: true }).eq("verdict", 1).gte("verdict_at", since),
    supabase.from("clusters").select("id", { count: "exact", head: true }).eq("verdict", -1).gte("verdict_at", since),
  ]);
  if (error) return <Failed />;
  const lot: VItem[] = todo
    .filter((r) => items.has(r.id))
    .slice(0, LOT)
    .map((r) => ({ ...items.get(r.id)!, m: r.m, score: Math.round(r.heft), priority: Math.round(r.forMe) }));
  if (!lot.length) return <Empty>Aucune news à juger {scope} : tout est déjà voté.</Empty>;
  const before = plus.error || moins.error ? null : { plus: plus.count ?? 0, moins: moins.count ?? 0 };
  return <UneALaFois lot={lot} before={before} scope={scope} />;
}

// V19. Bureau des inconnues : les questions permanentes, leur réponse du moment et ce qui reste ouvert
/** La loupe cherche sur 7 jours : un apport plus ancien n'a pas de lien (même règle que Mes questions) */
const LINK_DAYS = 6;
export async function InconnuesView({ supabase }: ViewProps) {
  const { questions, error } = await loadQuestions(supabase, { withHits: true });
  if (error) return <Failed />;
  if (!questions.length) return <Empty>Aucune question suivie. Ajoute-en dans Mes questions : chacune aura sa réponse datée et ce qui lui manque.</Empty>;
  const now = Date.now();
  const linkSince = now - LINK_DAYS * 86400_000;
  const list: Inconnue[] = questions.map((q) => ({
    id: q.id,
    text: q.text,
    createdAt: q.createdAt,
    status: q.status,
    summary: q.summary,
    open: q.open,
    progressAt: q.progressAt,
    waiting: q.waiting,
    hitCount: q.hitCount,
    hits: q.hits.map((h) => ({
      id: h.clusterId,
      title: h.title,
      href: h.title && h.at >= linkSince ? viewHref({ periode: "7j" }, "loupe", { news: h.clusterId }) : null,
      contribution: h.contribution,
      at: h.at,
    })),
  }));
  return <Inconnues questions={list} now={now} />;
}

// V20. Banc d'essai du tri : les poids de la priorité en curseurs, le classement recalculé dans le navigateur
const BANC = 20;
export function BancTriView({ rows, base, scope }: ViewProps) {
  const lot = topByAffair(rows, BANC + 5, byPriority)
    .map((x) => x.r)
    .filter((r) => {
      const t = r.shown ?? r.title_fr;
      return t && !mostlyNonLatin(t);
    })
    .slice(0, BANC);
  if (lot.length < 3) return <Empty>Pas assez de news notées {scope} pour comparer deux classements.</Empty>;
  const data: BancRow[] = lot.map((r) => ({
    id: r.id,
    title: (r.shown ?? r.title_fr)!,
    lang: r.lang,
    href: viewHref(base, "loupe", { news: r.id }),
    theme: r.category,
    scope: r.scope,
    consequence: r.consequence,
    editors: r.editors,
    pr: r.press_reliability,
    relevance: r.relevance,
    verdict: r.verdict,
    followed: r.followed,
    firstAt: Date.parse(r.first_at),
  }));
  return <BancTri rows={data} halfLife={halfLifeFor(hoursOf(base.periode))} now={Date.now()} scope={scope} />;
}

// V23. Écran mural ambiant : une affiche à la fois, lisible de loin, avec importance et fraîcheur
export async function EcranAmbiantView({ supabase, rows, cats, base, readLang, scope }: ViewProps) {
  const hours = hoursOf(base.periode);
  const strong = rows.filter((r) => r.m !== "mineure");
  const majors = topByAffair(strong.length >= 3 ? strong : rows, 8, byImportance).map((x) => x.r);
  const [{ signals }, { questions }] = await Promise.all([loadSignals(supabase, Math.min(72, hours), { limit: 8 }), loadQuestions(supabase, { withHits: true })]);
  const now = Date.now();
  const sigs = signals.filter((s) => s.tone !== "faible" && !majors.some((r) => r.id === s.c.id)).slice(0, 3);
  // Question qui a avancé ces dernières 48 h, avec la news qui l'a fait avancer
  const qs = questions.filter((q) => q.progressAt && now - q.progressAt < 48 * 3600_000 && q.hits[0]?.title && q.summary).slice(0, 2);
  const { items, error } = await loadItems(supabase, [...majors.map((r) => r.id), ...sigs.map((s) => s.c.id), ...qs.map((q) => q.hits[0].clusterId)], readLang, cats, base, { onlyVisible: false });
  if (error) return <Failed />;
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const withRank = (it: VItem): VItem => {
    const r = rowOf.get(it.id);
    return r ? { ...it, m: r.m, score: Math.round(r.heft), priority: Math.round(r.forMe) } : it;
  };
  const major: Poster[] = majors.flatMap((r) => (items.has(r.id) ? [{ role: "majeure" as const, item: withRank(items.get(r.id)!) }] : []));
  const signal: Poster[] = sigs.flatMap((s) => (items.has(s.c.id) ? [{ role: "signal" as const, item: withRank(items.get(s.c.id)!), note: mediaName(s.label, null) }] : []));
  const question: Poster[] = qs.flatMap((q) =>
    items.has(q.hits[0].clusterId) ? [{ role: "question" as const, item: withRank(items.get(q.hits[0].clusterId)!), note: q.summary, question: { text: q.text, status: q.status }, since: q.progressAt ?? undefined }] : [],
  );
  // Alternance : deux faits majeurs, puis un signal ou une question, tant qu'il en reste
  const posters: Poster[] = [];
  const side = [...signal, ...question];
  for (let i = 0; i < major.length || side.length; i += 2) {
    posters.push(...major.slice(i, i + 2));
    const s = side.shift();
    if (s) posters.push(s);
    if (i >= major.length && !side.length) break;
  }
  if (!posters.length) return <Empty>Aucune news importante {scope}.</Empty>;
  return <EcranAmbiant posters={posters} now={now} scope={scope} />;
}
