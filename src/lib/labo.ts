import "server-only";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { requireAuth } from "@/lib/session";
import { describe, type Cluster } from "@/components/NewsCard";
import { LIGHT_SELECT, byPriority, fetchPaged, foldDossiers, loadFull, rankRows, type LightRow, type Ranked } from "@/lib/tiers";
import { getCategories } from "@/lib/shared-reads";
import { getTopics } from "@/lib/topics";
import { loadQuestions } from "@/lib/questions";
import { getMilestones } from "@/lib/milestones";
import { getReadLang } from "@/lib/readlang-server";
import { shownSummary, type ReadLang } from "@/lib/readlang";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { colorOf } from "@/components/BubbleMap";
import { mostlyNonLatin } from "@/lib/script";
import type { Magnitude } from "@/lib/magnitude";
import { outletName, type CardMemory } from "@/lib/memory";

/**
 * Données du labo (/labo, validé par Emmanuel le 1/12/2026) : une seule lecture, sérialisable, partagée par
 * tous les modes d'accueil (Optique, Strates…) et par les sections communes. Rien n'est généré ici : tout
 * vient de la notation déjà faite. Aucune consommation d'IA en plus.
 */

/** Fenêtre du labo : 7 jours de news ; archives : 14 jours de comptes */
const DAYS = 7;
const ARCHIVE_DAYS = 14;
/** News chargées en entier : les plus prioritaires par thème, plus toutes celles des dernières 24 h (bornées) */
const PER_THEME = 45;
const LAST_DAY_MAX = 160;
const TOTAL_MAX = 380;

/** at : date de publication de l'article (ms), sinon null (sert à l'Écho de la carte adaptative) */
export type LaboArticle = {
  title: string;
  source: string;
  url: string | null;
  lead: boolean;
  flag: string | null;
  /** Pays du média (code ISO à 2 lettres) d'après la table publishers ; absent ou null s'il n'y est pas */
  country?: string | null;
  at: number | null;
  /** Domaine de l'article (sans www), pour classer la source dans « Confiance » */
  host: string | null;
};
/** Ce qui a changé depuis la dernière lecture (encart Mémoire de la carte adaptative), sans IA */
export type LaboMemory = CardMemory;
export type LaboNews = {
  id: number;
  title: string;
  /** Langue d'origine traduite (ja, zh…), sinon null */
  foreignLang: string | null;
  /** Drapeau de la carte (langue traduite, français, ou pays du média) */
  flag: string | null;
  summary: string | null;
  long: string | null;
  /** Intertitres de la version longue (sommaire) : n° du paragraphe ouvert et intertitre */
  longHeads: { at: number; t: string }[] | null;
  why: string | null;
  theme: string;
  /** Importance sans la fraîcheur (0 à 100), la note affichée */
  score: number;
  /** Priorité (avec fraîcheur), l'ordre */
  priority: number;
  relevance: number | null;
  /** Popularité (0 à 100), pour les anneaux de la carte adaptative */
  popularity: number;
  magnitude: Magnitude;
  firstAt: number;
  latestAt: number;
  source: string | null;
  sources: number;
  editors: number;
  xCount: number;
  href: string | null;
  topicIds: number[];
  dossierId: number | null;
  verdict: number | null;
  /** Arrivée depuis la visite précédente */
  isNew: boolean;
  articles: LaboArticle[];
  /** Genre de la news (annonce, étude, opinion…), pour sa durée de vie (Péremption) */
  kind: string | null;
  /** Dernière lecture (carte ouverte au cran Contexte ou Lecture), sinon null */
  readAt: number | null;
  /** Changements depuis cette lecture ; null s'il n'y en a pas (une hausse de popularité seule ne compte pas) */
  memory: LaboMemory | null;
};
export type LaboTheme = { slug: string; name: string; color: string };
export type LaboTopic = { id: number; slug: string; name: string; count: number; fresh: number; spark: number[] };
export type LaboQuestion = { id: number; text: string; status: string; summary: string | null; open: string | null; progressAt: number | null; hits: number[] };
/** count null : lecture échouée pour ce jour */
export type LaboDay = { day: string; count: number | null };
export type LaboMilestone = { date: string; title: string; topicId: number | null };
export type LaboData = {
  now: number;
  since: number;
  knownVisit: boolean;
  readLang: ReadLang;
  news: LaboNews[];
  themes: LaboTheme[];
  topics: LaboTopic[];
  questions: LaboQuestion[];
  days: LaboDay[];
  milestones: LaboMilestone[];
  /** News de la semaine (toutes, pas seulement celles chargées) */
  weekTotal: number;
  /** News arrivées en attente du prochain tri (72 h) ; null si la lecture a échoué */
  pending: number | null;
  lastCollect: number | null;
  lastScore: number | null;
  error: string | null;
};

const TZ = "Asia/Dubai";
const dayKey = (ms: number) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: TZ });
/** Minuit (heure de Dubaï, UTC+4 sans heure d'été) du jour civil qui contient ms */
const DUBAI_OFFSET = 4 * 3600_000;
const dubaiMidnight = (ms: number) => Math.floor((ms + DUBAI_OFFSET) / 86_400_000) * 86_400_000 - DUBAI_OFFSET;

export async function loadLabo(): Promise<LaboData> {
  // Protège tous les appelants, même si le layout est rendu en parallèle de la page
  await requireAuth();
  const supabase = db();
  const now = Date.now();
  const jar = await cookies();
  const prev = previousVisit(now, jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const knownVisit = prev !== null && now - prev <= DAYS * 24 * 3600_000;
  const since = knownVisit ? prev! : now - 24 * 3600_000;
  const weekAgo = new Date(now - DAYS * 24 * 3600_000).toISOString();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const visible = <Q extends { gt: any; or: any; eq: any }>(q: Q): Q =>
    q.gt("source_count", 0).eq("x_only", false).or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");

  type Row = LightRow & { kind: string | null; scored_at: string | null };
  // Archives : un compte par jour civil de Dubaï (14 petites requêtes « head », pas de lignes rapatriées)
  const today0 = dubaiMidnight(now);
  const archiveCount = (i: number) =>
    visible(supabase.from("clusters").select("id", { count: "exact", head: true }))
      .gte("first_at", new Date(today0 - i * 86_400_000).toISOString())
      .lt("first_at", new Date(today0 - (i - 1) * 86_400_000).toISOString())
      .not("scored_at", "is", null)
      .then((r) => (r.error ? null : (r.count ?? 0)));
  const [weekRes, archCounts, catsRes, topicList, qRes, ms, readLang, pendRes, collectRes, scoreRes, pubRes] = await Promise.all([
    fetchPaged<Row>((from, to) =>
      visible(supabase.from("clusters").select(`${LIGHT_SELECT}, kind, scored_at`))
        .gte("first_at", weekAgo)
        .order("first_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    ),
    Promise.all(Array.from({ length: ARCHIVE_DAYS }, (_, i) => archiveCount(i))),
    getCategories(),
    getTopics(),
    loadQuestions(supabase, { withHits: true }),
    getMilestones(undefined, 120).catch(() => ({ rows: [], error: true })),
    getReadLang(),
    supabase.from("clusters").select("id", { count: "exact", head: true }).is("scored_at", null).gte("first_seen_at", new Date(now - 72 * 3600_000).toISOString()),
    supabase.from("runs").select("finished_at").eq("kind", "collect").in("status", ["ok", "partial"]).not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("scoring_runs").select("finished_at").eq("label", "notation").not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1).maybeSingle(),
    // Pays des rédactions (mode Méridien) : petite table remplie une fois (0038), deux colonnes, quelques centaines de lignes
    fetchPaged<{ key: string; country: string }>((from, to) => supabase.from("publishers").select("key, country").not("country", "is", null).order("key").range(from, to), 3000),
  ]);
  // Lecture facultative : en cas d'échec, les articles restent sans pays (le mode retombe sur la langue)
  const pubs = new Map(pubRes.error ? [] : pubRes.data.map((p) => [p.key, p.country]));

  const cats = ((catsRes.data ?? []) as { slug: string; name: string }[]).filter((c) => c.slug);
  const themes: LaboTheme[] = cats.map((c) => ({ slug: c.slug, name: c.name, color: colorOf(c.slug) }));
  const known = new Set(themes.map((t) => t.slug));

  const usable = weekRes.data.filter((r) => r.kind !== "depot" && r.scored_at);
  const ranked = await rankRows(supabase, usable, DAYS * 24);
  const error = weekRes.error?.message ?? ranked.error?.message ?? null;
  const { heads } = foldDossiers(ranked.rows);

  // Sélection : les meilleures de chaque thème sur la semaine, puis tout le dernier jour, sans doublon
  const pick = new Map<number, Ranked>();
  for (const t of themes) for (const r of heads.filter((h) => h.category === t.slug).sort(byPriority).slice(0, PER_THEME)) pick.set(r.id, r);
  for (const r of heads.filter((h) => now - Date.parse(h.first_at) < 24 * 3600_000).sort(byPriority).slice(0, LAST_DAY_MAX)) pick.set(r.id, r);
  const chosen = [...pick.values()].sort(byPriority).slice(0, TOTAL_MAX);
  const { byId } = await loadFull(supabase, chosen.map((r) => r.id));

  const news: LaboNews[] = [];
  for (const r of chosen) {
    const c = byId.get(r.id);
    if (!c) continue;
    const d = describe(c);
    // Jamais le texte d'origine d'une langue étrangère : la news attend sa traduction
    if (d.awaitingTranslation) continue;
    news.push(toNews(c, r, d, readLang, since, known, pubs));
  }

  // Sujets suivis : volume de la semaine et courbe par jour
  const topicRows = new Map<number, Ranked[]>();
  for (const r of ranked.rows) for (const t of r.topicIds) (topicRows.get(t) ?? topicRows.set(t, []).get(t)!).push(r);
  // Barres par jour civil de Dubaï (la dernière = aujourd'hui), pas par tranches glissantes de 24 h
  const dayStart = (i: number) => today0 - (DAYS - 1 - i) * 86_400_000;
  const topics: LaboTopic[] = topicList.map((t) => {
    const rows = topicRows.get(t.id) ?? [];
    const spark = Array.from({ length: DAYS }, (_, i) => rows.filter((r) => Date.parse(r.first_at) >= dayStart(i) && Date.parse(r.first_at) < dayStart(i + 1)).length);
    return { id: t.id, slug: t.slug, name: t.name, count: rows.length, fresh: rows.filter((r) => Date.parse(r.first_at) >= since).length, spark };
  });

  const days: LaboDay[] = archCounts.map((count, i) => ({ day: dayKey(today0 - i * 86_400_000 + 12 * 3600_000), count }));

  return {
    now,
    since,
    knownVisit,
    readLang,
    news,
    themes,
    topics,
    questions: qRes.questions
      .filter((q) => q.archivedAt === null)
      .map((q) => ({ id: q.id, text: q.text, status: q.status, summary: q.summary, open: q.open, progressAt: q.progressAt, hits: q.hits.map((h) => h.clusterId) })),
    days,
    milestones: ms.rows.map((m) => ({ date: m.event_date, title: m.title, topicId: m.topic_id })),
    weekTotal: usable.length,
    pending: pendRes.error ? null : (pendRes.count ?? 0),
    lastCollect: collectRes.data?.finished_at ? Date.parse(collectRes.data.finished_at) : null,
    lastScore: scoreRes.data?.finished_at ? Date.parse(scoreRes.data.finished_at) : null,
    error,
  };
}

/** Agrégateurs et hébergeurs de flux : la rédaction n'est pas le site du flux (même liste que source_publisher en base) */
const GENERIC_HOSTS = new Set(["raw.githubusercontent.com", "youtube.com", "medium.com", "feeds.feedburner.com", "feeds.feedblitz.com", "rss.app", "feeds.simplecast.com", "anchor.fm", "news.google.com"]);
const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");
/** Clé publishers d'un article (comme mention_publisher en base), quand elle se déduit sans l'id de la source */
function publisherKey(src: { kind: string; url?: string } | null | undefined, originHost: string | null | undefined): string | null {
  if (!src || src.kind !== "rss") return null;
  if (originHost) return `site:${bareHost(originHost)}`;
  const m = src.url ? /^https?:\/\/([^/:?#]+)/i.exec(src.url) : null;
  const h = m ? bareHost(m[1]) : null;
  return h && !GENERIC_HOSTS.has(h) ? `site:${h}` : null;
}

export function toNews(c: Cluster, r: Ranked, d: ReturnType<typeof describe>, mode: ReadLang, since: number, known: Set<string>, pubs: Map<string, string>): LaboNews {
  // Titre : la langue de lecture du site ; une langue étrangère reste en anglais traduit (ou en français)
  const title = mode === "fr" && c.title_fr ? c.title_fr : d.title;
  const summary = shownSummary(c, mode, d.excerpt);
  const articles: LaboArticle[] = [...c.articles]
    .sort((a, b) => a.id - b.id)
    .filter((a) => a.mentions.some((m) => m.sources && m.sources.kind !== "x"))
    .slice(0, 8)
    .map((a) => {
      // Même mention (non X) pour le média et la langue
      const src = a.mentions.find((m) => m.sources && m.sources.kind !== "x")?.sources;
      const lang = src?.lang ?? null;
      // Un article dans une langue étrangère n'affiche jamais son titre d'origine, ni un titre en écriture non latine
      const foreign = Boolean(lang && lang !== "fr" && lang !== "en") || mostlyNonLatin(a.title);
      const outlet = outletName(a.origin_name || src?.name, lang) ?? "Source";
      return {
        title: foreign ? `Article de ${outlet}, traduit dans la news` : a.title,
        source: outlet,
        url: /^https?:\/\//i.test(a.url) ? a.url : null,
        lead: d.href === a.url,
        flag: foreign && lang && lang !== "fr" && lang !== "en" ? lang : null,
        country: pubs.get(publisherKey(src, a.origin_host) ?? "") ?? null,
        at: a.published_at && !Number.isNaN(Date.parse(a.published_at)) ? Date.parse(a.published_at) : null,
        host: hostOf(a.url),
      };
    });
  const firstAt = Date.parse(r.first_at);
  return {
    id: c.id,
    title,
    foreignLang: d.foreignLang,
    flag: d.flag,
    summary,
    // La version longue n'existe qu'en français (règle du 28/11)
    long: c.long_fr ?? null,
    longHeads: c.long_heads?.length ? c.long_heads : null,
    why: c.why_fr,
    theme: c.category && known.has(c.category) ? c.category : "autre",
    score: Math.round(r.heft),
    priority: r.forMe,
    relevance: r.relevance,
    popularity: Math.round(r.popularity ?? 0),
    magnitude: r.m,
    firstAt,
    latestAt: Date.parse(c.latest_at),
    source: outletName(d.mainSource, d.foreignLang),
    sources: d.sources.length,
    editors: r.editors,
    xCount: c.x_count ?? 0,
    href: d.href ?? null,
    topicIds: r.topicIds,
    dossierId: r.dossier_id,
    verdict: c.verdict,
    isNew: firstAt >= since,
    articles,
    kind: c.kind ?? null,
    readAt: c.memory?.readAt ?? null,
    memory: c.memory ?? null,
  };
}

const hostOf = (u: string): string | null => {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(u);
  return m ? bareHost(m[1]) : null;
};

