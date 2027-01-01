import { LangFlag, nativeFlag } from "./Flags";
import { CarteSite, type CardSignals } from "./CarteSite";
import { lifeOf, lifeText, trustOf } from "./labo/signaux";
import { Dismissable } from "./Dismissable";
import { isFrench } from "@/lib/lang";
import { mostlyNonLatin, scriptLang } from "@/lib/script";
import Link from "next/link";
import { IconAccount, IconArticle, IconChevron, IconClock, IconFollow, IconHot, IconNew, IconSocial, IconSources, IconTrendUp } from "./Icons";
import { risingLabel, type Rising } from "@/lib/rising";
import type { TopicMap } from "@/lib/topics";
import type { ReactNode } from "react";

type Mention = {
  discussion_url: string | null;
  points?: number;
  comments?: number;
  first_seen_at?: string;
  sources: { name: string; reliability: number; kind: string; url?: string; lang?: string | null } | null;
};

/**
 * Le média d'un article, comme la base le compte (mention_publisher, migration 0034) : un relais Google News
 * prend le nom et le site du vrai média, pour qu'un même article ne compte jamais pour deux rédactions.
 */
function outletOf(a: Article, s: NonNullable<Mention["sources"]>): { key: string; name: string } {
  if (s.kind === "rss" && a.origin_host) return { key: `site:${a.origin_host}`, name: a.origin_name || s.name };
  if (s.kind === "rss" && s.url) {
    try {
      const host = new URL(s.url).hostname.toLowerCase().replace(/^www\./, "");
      if (host !== "news.google.com") return { key: `site:${host}`, name: s.name };
    } catch {
      /* lien de flux illisible : on garde le nom */
    }
  }
  return { key: `src:${s.name}`, name: s.name };
}

/** Colonnes à lire pour afficher une carte. */
export const CLUSTER_SELECT =
  "id, title, title_full, title_fr, summary_fr, title_en, summary_en, lang, why_fr, long_fr, long_heads, category, relevance, popularity, pickups, source_count, published_at, first_seen_at, latest_at, scored_at, verdict, verdict_reason, kind, ai_hidden, x_count, x_views, x_only, articles(id, url, title, excerpt, published_at, origin_host, origin_name, content_status, mentions(discussion_url, points, comments, first_seen_at, sources(name, reliability, kind, url, lang)), x_posts(views, likes, reposts, quotes, posted_at)), cluster_topics(topic_id)";

type XStats = { views: number | null; likes: number; reposts: number; quotes: number; posted_at?: string | null };
export type Article = { id: number; url: string; title: string; excerpt: string | null; published_at: string | null; origin_host?: string | null; origin_name?: string | null; content_status?: string | null; mentions: Mention[]; x_posts?: XStats[] };

/** Intertitre d'une version longue : n° du paragraphe qu'il ouvre (0 = premier) */
export type LongHead = { at: number; t: string };
/** Ce qui a changé depuis la dernière lecture (encart Mémoire de la carte), sans IA */
export type CardMemory = { readAt: number; added: string[]; newSources: string[]; popFrom: number; popTo: number; longChanged: boolean };

export type Cluster = {
  id: number;
  title: string;
  /** Titre complet retrouvé à la notation quand l'agrégateur l'a coupé (affiché avec « titre reconstitué ») */
  title_full?: string | null;
  title_fr: string | null;
  summary_fr: string | null;
  /** Traduction anglaise d'une news venue d'une source en langue étrangère (affichée par défaut) */
  title_en?: string | null;
  /** Langue d'origine retenue à la notation (ja, zh, ko, de…), null pour l'anglais et le français */
  lang?: string | null;
  summary_en?: string | null;
  /** Signal « Ça monte » (0064), posé par loadFull ; absent si la news ne monte pas */
  rising?: Rising | null;
  why_fr: string | null;
  /** Version longue en français (300 à 500 mots), pour les news qui ont du poids */
  long_fr?: string | null;
  /** Intertitres de la version longue (sommaire de la carte), pour les versions écrites depuis le 1/12 */
  long_heads?: LongHead[] | null;
  /** Mémoire : posée par loadFull quand la news a changé depuis la dernière lecture */
  memory?: CardMemory | null;
  category: string | null;
  relevance: number | null;
  popularity: number;
  /** Rédactions indépendantes qui ont repris la news (au-delà de la première) */
  pickups?: number | null;
  source_count: number;
  published_at: string | null;
  first_seen_at: string;
  latest_at: string;
  scored_at: string | null;
  verdict: number | null;
  verdict_reason: string | null;
  kind: string | null;
  ai_hidden: string | null;
  /** Résumé X : nombre de posts, vues cumulées, news faite uniquement de posts X (« pépite ») */
  x_count?: number;
  x_views?: number;
  x_only?: boolean;
  articles: Article[];
  cluster_topics?: { topic_id: number }[];
};

const safeHref = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : undefined);

/** Extrait nettoyé : sans le titre répété en tête, raccourci. */
function cleanExcerpt(excerpt: string | null | undefined, title: string): string | null {
  let e = excerpt?.trim() ?? "";
  if (e.toLowerCase().startsWith(title.trim().toLowerCase())) e = e.slice(title.trim().length).replace(/^[\s:.\-–—]+/, "");
  if (e.length < 20) return null;
  return e.length > 320 ? `${e.slice(0, 320).replace(/\s+\S*$/, "")}…` : e;
}

/** Langue étrangère portée par l'une des sources de l'article */
const sourceLang = (a: Article) => a.mentions.find((m) => m.sources?.lang)?.sources?.lang ?? null;
/** Extrait d'un article, sauf en écriture non latine : jamais le texte d'origine étranger, même quand le titre vient d'un média anglophone */
const readableExcerpt = (a: Article | undefined) => (a?.excerpt && !mostlyNonLatin(a.excerpt) ? a.excerpt : null);

const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
/** 1234567 → « 1,2 M » */
export const fmtCount = (n: number) => compact.format(n);

type XPostLine = { name: string; url: string; text: string; views: number | null; likes: number; reposts: number; posted_at: string | null };

/** Posts X d'une news, les plus vus d'abord */
function xPostsOf(articles: Article[]): XPostLine[] {
  const out: XPostLine[] = [];
  for (const a of articles) {
    const src = a.mentions.find((m) => m.sources?.kind === "x")?.sources;
    const st = a.x_posts?.[0];
    if (!src || !st) continue;
    out.push({
      name: src.name.replace(/^X · /, ""),
      url: a.url,
      text: a.title.replace(/^@\w+ : /, ""),
      views: st.views,
      likes: st.likes,
      reposts: st.reposts + st.quotes,
      posted_at: st.posted_at ?? null,
    });
  }
  return out.sort((x, y) => (y.views ?? 0) - (x.views ?? 0) || y.likes - x.likes);
}

export function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 60) return `${Math.max(min, 1)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} j`;
}

const TRENDING_KINDS = new Set(["github", "hf_models"]);

export const RELIABILITY = ["", "Très peu fiable", "Peu fiable", "Moyenne", "Fiable", "Très fiable"];

/** « Chaud » : popularité ≥ 37, soit au moins 3 rédactions, ou 2 avec une vraie discussion (Hacker News…), en moins de 24 h */
const HOT_POPULARITY = 37;
const HOT_HOURS = 24;
/** Le texte complet reste en base 7 jours pleins, plus le jour en cours (migration 0080) */
const TEXT_DAYS = 8;
/** En dessous, une publication plus récente n'est pas comptée comme une reprise. */
const RELAY_MIN_MS = 3600_000;

type SourceLink = { name: string; url: string; reliability: number; discussion: string | null };

/** Mots courts qui peuvent vraiment finir un titre (anglais, français, sigles) */
const SHORT_END = new Set(["ai", "ia", "us", "uk", "eu", "un", "it", "is", "be", "do", "go", "up", "on", "in", "of", "to", "at", "by", "me", "we", "tv", "vr", "ar", "x", "a", "i", "y", "ou", "où", "là", "le", "la", "et", "en", "il", "va", "pc", "5g", "4k"]);

/**
 * Google News coupe parfois un titre trop long en plein mot (« …for completely different r »), sans le signaler.
 * On retire alors le bout de mot et on met « … » : le titre reste incomplet, mais il ne finit plus sur un fragment.
 */
export function tidyCutTitle(t: string): string {
  const s = t.trim();
  if (s.length < 90 || /[.!?…»"”')\]]$/.test(s)) return s;
  const m = s.match(/^(.*\S)\s+(\p{L}{1,2})$/u);
  if (!m || SHORT_END.has(m[2].toLowerCase())) return s;
  return `${m[1].replace(/[,;:–-]+$/, "")}…`;
}

/**
 * Ce qu'on affiche d'un sujet, partagé entre le fil et le Briefing.
 * L'article principal est celui de la rédaction la plus fiable (sinon le premier enregistré) : il fournit le lien, la source principale,
 * l'extrait et la langue d'origine.
 */
export function describe(c: Cluster) {
  const articles = [...c.articles].sort((a, b) => a.id - b.id);
  // Dès qu'il y a de la presse, le titre et le lien viennent de l'article de la rédaction la plus fiable
  // (le plus ancien à fiabilité égale), jamais d'un post X
  const pressReliability = (a: Article) =>
    Math.max(-1, ...a.mentions.filter((m) => m.sources && m.sources.kind !== "x").map((m) => m.sources!.reliability));
  const press = articles.filter((a) => pressReliability(a) >= 0 && a.title?.trim());
  const bestPress = press.reduce<Article | undefined>((best, a) => (!best || pressReliability(a) > pressReliability(best) ? a : best), undefined);
  const main = (!c.x_only && bestPress) || articles[0];
  const original = main && bestPress && main === bestPress ? main.title : c.title;
  // Source en langue étrangère : on montre la traduction anglaise (bascule vers le français), à défaut le
  // français seul, jamais le texte d'origine. La langue retenue à la notation fait foi ; avant, celle de la
  // source la plus fiable de l'article principal (comme la base la calcule).
  const mainLang =
    [...(main?.mentions ?? [])]
      .filter((m) => m.sources && (c.x_only || m.sources.kind !== "x"))
      .sort((a, b) => b.sources!.reliability - a.sources!.reliability)[0]?.sources?.lang ?? null;
  // Ni la notation ni la source ne donnent la langue (post X en japonais…) : l'écriture du texte la trahit
  const foreignLang = c.lang ?? mainLang ?? scriptLang(`${original} ${c.title}`);
  const englishReady = Boolean(foreignLang && c.title_en);
  const frenchOnly = Boolean(foreignLang && !c.title_en && c.title_fr);
  /** Source étrangère pas encore traduite : la carte attend la prochaine notation (moins d'une heure) */
  const awaitingTranslation = Boolean(foreignLang && !c.title_en && !c.title_fr);
  // Titre coupé par l'agrégateur : le titre complet retrouvé à la notation, s'il prolonge bien celui-ci
  const head = original.trim().replace(/\s+\S{1,2}$/, "").slice(0, 60).toLowerCase();
  const rebuilt = !englishReady && !frenchOnly && !!c.title_full && head.length >= 20 && c.title_full.toLowerCase().startsWith(head) && c.title_full.trim() !== original.trim();
  const title = englishReady ? c.title_en! : frenchOnly ? c.title_fr! : rebuilt ? c.title_full! : main?.origin_host ? tidyCutTitle(original) : original;
  const bySource = new Map<string, SourceLink>();
  for (const a of articles) {
    for (const m of a.mentions) {
      if (!m.sources) continue;
      const o = outletOf(a, m.sources);
      const prev = bySource.get(o.key);
      // Même média par deux chemins (flux direct et Google News) : on garde le plus fiable
      if (prev && prev.reliability >= m.sources.reliability) continue;
      bySource.set(o.key, { name: o.name, url: a.url, reliability: m.sources.reliability, discussion: m.discussion_url ?? prev?.discussion ?? null });
    }
  }
  const sources = [...bySource.values()];
  const mainMention = main?.mentions.find((m) => m.sources)?.sources;
  const mainSource = (main && mainMention ? bySource.get(outletOf(main, mainMention).key)?.name : null) ?? sources[0]?.name ?? null;
  const others = sources.length - (mainSource ? 1 : 0);

  const kinds = articles.flatMap((a) => a.mentions.map((m) => m.sources?.kind));
  const trending = kinds.length > 0 && kinds.every((k) => k && TRENDING_KINDS.has(k));
  const firstAt = c.published_at ?? c.first_seen_at;
  const relayed = new Date(c.latest_at).getTime() - new Date(firstAt).getTime() > RELAY_MIN_MS;
  const hot = c.source_count >= 2 && c.popularity >= HOT_POPULARITY && Date.now() - new Date(firstAt).getTime() < HOT_HOURS * 3600_000;
  const excerpt = englishReady
    ? (c.summary_en ?? null)
    : frenchOnly
      ? (c.summary_fr ?? null)
    : (cleanExcerpt(readableExcerpt(main), title) ?? cleanExcerpt(articles.find((a) => a !== main && !sourceLang(a) && cleanExcerpt(readableExcerpt(a), a.title))?.excerpt, title));
  const xPosts = xPostsOf(articles);
  const xCount = Math.max(c.x_count ?? 0, xPosts.length);
  const xViews = Math.max(c.x_views ?? 0, xPosts.reduce((t, p) => t + (p.views ?? 0), 0));

  return {
    title,
    href: safeHref(main?.url),
    excerpt,
    // Traduction française seule : affichée comme un texte français, sans bascule
    originalIsFrench: frenchOnly || (!foreignLang && isFrench(title)),
    /** Texte de l'article déjà lu par la collecte : lisible sur place 7 jours (ensuite rangé dans les archives), jamais pour une langue étrangère */
    readable: !foreignLang && Date.now() - new Date(c.latest_at).getTime() < TEXT_DAYS * 86400_000 && press.some((a) => a.content_status === "ok"),
    /** Drapeau de la carte : langue d'origine traduite, sinon français, sinon pays du média anglophone */
    flag: foreignLang ?? nativeFlag(!foreignLang && isFrench(title), main?.url, main?.origin_host),
    /** Langue d'origine d'une source étrangère (ja, zh, ko, de…), sinon null : drapeau et bascule EN | FR */
    foreignLang,
    /** Source étrangère pas encore traduite : ne pas afficher la carte (jamais le texte d'origine) */
    awaitingTranslation,
    /** Titre coupé par Google News, complété à la notation (version d'origine) */
    titleRebuilt: rebuilt,
    sources: [...sources].sort((x, y) => y.reliability - x.reliability),
    mainSource,
    others,
    hot,
    // « Ça monte » : de plus en plus de médias distincts la reprennent ces 3 dernières heures
    rising: c.rising ? risingLabel(c.rising) : null,
    // Chronologie : toujours la première apparition, et la dernière reprise si elle existe
    first: trending
      ? `En tendance depuis ${ago(c.first_seen_at)}`
      : c.published_at
        ? `Publié il y a ${ago(c.published_at)}`
        : `Repéré il y a ${ago(c.first_seen_at)}`,
    relay: !trending && relayed ? `repris il y a ${ago(c.latest_at)}` : null,
    relayed,
    xPosts,
    // « 3 posts X · 1,2 M vues » ; rien si aucun post X
    x:
      xCount > 0
        ? `${xCount === 1 ? "1 post X" : `${xCount} posts X`}${xViews > 0 ? ` · ${fmtCount(xViews)} vues` : ""}`
        : null,
    xOnly: !!c.x_only,
  };
}

type Info = ReturnType<typeof describe>;

/** Ligne d'infos, toujours dans le même ordre : thème · chronologie · sources · état. */
export function MetaLine({ d, category, isNew, topics }: { d: Info; category?: string | null; isNew?: boolean; topics?: { slug: string; name: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
      {category && <span className="font-semibold text-accent">{category}</span>}
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <IconClock size={14} className="text-subtle" />
        {d.first}
        {d.relay && <span className="text-subtle"> · {d.relay}</span>}
      </span>
      {/* Drapeau de la langue de l'article devant sa source (variante A choisie par Emmanuel le 1er décembre) */}
      {(d.mainSource || d.flag) && (
        <span className="inline-flex items-center gap-1.5">
          {d.flag && <LangFlag lang={d.flag} />}
          {d.mainSource}
          {d.others > 0 && <span className="text-subtle"> +{d.others}</span>}
        </span>
      )}
      {d.titleRebuilt && (
        <span className="text-xs text-subtle" title="Titre coupé par Google News, complété à la notation">
          titre reconstitué
        </span>
      )}
      {d.x && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={d.xOnly ? "Post X sans article de presse" : "Posts X qui parlent de cette news"}>
          <IconSocial size={14} className="text-subtle" />
          {d.x}
        </span>
      )}
      {d.rising && (
        <span className="inline-flex items-center gap-1 self-center rounded-full border border-accent/40 py-px pl-1.5 pr-2 text-xs font-semibold text-accent-fg" title={d.rising}>
          <IconTrendUp size={14} className="text-accent" />
          Ça monte
          <span className="sr-only"> : {d.rising}</span>
        </span>
      )}
      {d.hot && (
        <span className="inline-flex items-center gap-1 self-center rounded-full bg-accent-soft py-px pl-1.5 pr-2 text-xs font-semibold text-accent-fg" title="Repris par au moins 3 sources en moins de 24 h">
          <IconHot size={14} className="text-accent" />
          Chaud
        </span>
      )}
      {topics && topics.length > 0 && (
        <span className="inline-flex items-center gap-1.5 self-center">
          {topics.slice(0, 2).map((t) => (
            <Link
              key={t.slug}
              href={`/fil?sujet=${encodeURIComponent(t.slug)}`}
              className="inline-flex items-center gap-1 rounded-full border border-line-strong py-px pl-1.5 pr-2 text-xs text-fg hover:border-accent/60"
              title={`Sujet suivi : ${t.name}`}
            >
              <IconFollow size={13} className="text-accent" />
              {t.name}
            </Link>
          ))}
          {topics.length > 2 && <span className="text-xs text-subtle">+{topics.length - 2}</span>}
        </span>
      )}
      {isNew && (
        <span className="inline-flex items-center gap-1 self-center rounded-full bg-fresh-soft py-px pl-1.5 pr-2 text-xs font-semibold text-fresh" title="Apparu depuis ta dernière visite">
          <IconNew size={14} />
          Nouveau
        </span>
      )}
    </div>
  );
}

export const DISCUSSION_KINDS = new Set(["hn", "reddit"]);
const TZ = "Asia/Dubai";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "short" });
const plural = (n: number, one: string, many: string) => `${fmtCount(n)} ${n > 1 ? many : one}`;

/** Écart entre deux moments de la frise : « +14 min », « +1 h 39 », « +3 j ». */
function gapLabel(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `+${min} min`;
  if (min < 48 * 60) return `+${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
  return `+${Math.round(min / 1440)} j`;
}

type TimelineEvent = {
  key: string;
  at: string;
  /** true : heure de repérage par Pulse Vision, faute d'heure de publication */
  seen: boolean;
  kind: "article" | "x" | "discussion";
  label: string;
  url: string | undefined;
  reliability: number;
  detail: string | null;
  discussion: string | undefined;
  quote: string | null;
};

/**
 * Chronologie d'une news : une ligne par source (la première fois qu'elle en parle),
 * les 3 posts X les plus vus et les discussions (Hacker News, Reddit), dans l'ordre du temps.
 */
export function timelineOf(c: Cluster, d: Info): TimelineEvent[] {
  const bySource = new Map<string, TimelineEvent>();
  for (const a of c.articles) {
    for (const m of a.mentions) {
      const s = m.sources;
      if (!s || s.kind === "x") continue; // les posts X ont leurs propres lignes, avec leurs chiffres
      const isDiscussion = DISCUSSION_KINDS.has(s.kind);
      // Une discussion (Hacker News, Reddit) date du moment où on l'a vue, pas de l'article qu'elle commente
      const published = isDiscussion ? null : a.published_at;
      const at = published ?? m.first_seen_at ?? c.first_seen_at;
      // Un fil de discussion par lien (plusieurs fils d'un même site restent distincts) ; un article par source
      const o = outletOf(a, s);
      const key = isDiscussion ? `d-${m.discussion_url ?? s.name}` : `s-${o.key}`;
      const prev = bySource.get(key);
      if (prev && new Date(prev.at) <= new Date(at)) continue;
      const stats = [m.points ? plural(m.points, "point", "points") : null, m.comments ? plural(m.comments, "commentaire", "commentaires") : null].filter(Boolean).join(" · ");
      bySource.set(key, {
        key,
        at,
        seen: !isDiscussion && !published,
        kind: isDiscussion ? "discussion" : "article",
        label: isDiscussion ? `Discussion sur ${s.name}` : o.name,
        url: safeHref(isDiscussion ? m.discussion_url : a.url),
        reliability: isDiscussion ? 0 : s.reliability,
        detail: stats || null,
        discussion: isDiscussion ? undefined : safeHref(m.discussion_url),
        quote: null,
      });
    }
  }
  const events = [...bySource.values()];
  for (const x of d.xPosts.slice(0, 3)) {
    const art = c.articles.find((a) => a.url === x.url);
    const at = x.posted_at ?? art?.published_at ?? art?.mentions.find((m) => m.sources?.kind === "x")?.first_seen_at ?? c.first_seen_at;
    events.push({
      key: `x-${x.url}`,
      at,
      seen: !x.posted_at && !art?.published_at,
      kind: "x",
      label: `Sur X, ${x.name}`,
      url: safeHref(x.url),
      reliability: 0,
      detail: [x.views != null && `${fmtCount(x.views)} vues`, `${fmtCount(x.likes)} j'aime`, plural(x.reposts, "partage", "partages")].filter(Boolean).join(" · "),
      discussion: undefined,
      // Jamais un post en écriture étrangère (règle du 28/11)
      quote: d.xPosts.length > 1 && !mostlyNonLatin(x.text) ? x.text : null,
    });
  }
  return events.sort((p, q) => new Date(p.at).getTime() - new Date(q.at).getTime());
}

/** Jauge de fiabilité en 5 crans, discrète ; le mot est lisible au survol, au clavier et (sur téléphone) en clair. */
function Reliability({ value }: { value: number }) {
  if (!value) return null;
  return (
    <span className="group/rel relative inline-flex gap-0.5 rounded-sm align-middle" role="img" tabIndex={0} aria-label={`Fiabilité : ${RELIABILITY[value]}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`h-2.5 w-1 rounded-[1px] ${i <= value ? "bg-subtle" : "bg-line-strong"}`} />
      ))}
      {/* Libellé visible au survol et au focus clavier (un title ne s'affiche pas au clavier) */}
      <span aria-hidden className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-line-strong bg-raised px-2 py-1 text-xs text-fg group-hover/rel:block group-focus-visible/rel:block">
        Fiabilité : {RELIABILITY[value]}
      </span>
    </span>
  );
}

/** Grande carte de score : chiffre sur 100 et barre. */
function ScoreCard({ label, hint, value, fill }: { label: string; hint: string; value: number | null; fill: string }) {
  return (
    <div className="rounded-lg bg-raised px-3 py-2.5">
      <div className="flex justify-between gap-2 text-[13px] text-muted">
        <span>{label}</span>
        <span className="hidden text-right sm:inline">{hint}</span>
      </div>
      {value === null ? (
        <div className="mt-1 text-sm italic text-subtle">non évaluée</div>
      ) : (
        <>
          <div className="text-2xl font-semibold tabular-nums leading-tight text-fg">
            {value}
            <span className="text-[13px] font-normal text-subtle"> /100</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line-strong" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
            <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.max(4, value)}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

const EVENT_ICON = { article: IconArticle, x: IconAccount, discussion: IconSocial } as const;

/** Panneau repliable : les deux scores en tête, puis la frise des sources avec l'heure de chacune. */
export function SourceDetails({ c, d, open }: { c: Cluster; d: Info; open?: boolean }) {
  const events = timelineOf(c, d);
  const nSources = events.filter((e) => e.kind !== "discussion").length;
  const nTalks = events.length - nSources;
  const title = [nSources > 1 ? `${nSources} sources` : nSources === 1 ? "Source" : null, nTalks > 0 ? (nTalks > 1 ? `${nTalks} discussions` : "1 discussion") : null].filter(Boolean).join(" et ") || "Détails";
  return (
    <details className="group text-sm" open={open}>
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
        <IconSources size={16} />
        {title}
        <IconChevron size={14} className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="mt-3 flex flex-col gap-4 rounded-xl border border-line bg-bg/60 p-4">
        <div className="grid grid-cols-2 gap-3">
          <ScoreCard label="Pertinence" hint="pour toi" value={c.relevance} fill="bg-accent" />
          <ScoreCard label="Popularité" hint="reprises et discussions" value={c.popularity} fill="bg-muted" />
        </div>
        <ol className="m-0 list-none p-0">
          {events.map((e, i) => {
            const prev = events[i - 1];
            const newDay = i > 0 && dayOf(e.at) !== dayOf(prev.at);
            const Icon = EVENT_ICON[e.kind];
            const last = i === events.length - 1;
            return (
              <li key={e.key} className="relative grid grid-cols-[3rem_0.875rem_minmax(0,1fr)] gap-x-2.5 pb-3">
                {!last && <span aria-hidden className="absolute bottom-0 left-[calc(3rem+0.625rem+0.4375rem)] top-4 w-px -translate-x-1/2 bg-line-strong" />}
                <time dateTime={e.at} className="pt-px tabular-nums text-fg">
                  {hhmm(e.at)}
                </time>
                <span aria-hidden className={`relative z-10 mt-1.5 h-2.5 w-2.5 justify-self-center rounded-full border-[1.5px] ${i === 0 ? "border-accent bg-accent" : "border-subtle bg-bg"}`} />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <Icon size={14} className="shrink-0 text-subtle" />
                    {e.url ? (
                      <a href={e.url} target="_blank" rel="noreferrer noopener" className="text-fg underline-offset-4 hover:underline">
                        {e.label}
                      </a>
                    ) : (
                      <span className="text-fg">{e.label}</span>
                    )}
                    <Reliability value={e.reliability} />
                    {e.discussion && (
                      <a href={e.discussion} target="_blank" rel="noreferrer noopener" className="text-xs text-muted underline-offset-4 hover:text-fg hover:underline">
                        discussion
                      </a>
                    )}
                  </span>
                  <span className="text-xs text-subtle">
                    {(
                      [
                        [i === 0 ? `${dayOf(e.at)} · première apparition` : `${gapLabel(new Date(e.at).getTime() - new Date(prev.at).getTime())}${newDay ? ` · ${dayOf(e.at)}` : ""}`, ""],
                        [e.seen ? "heure de repérage" : null, ""],
                        // Sur téléphone, pas de survol : le mot de la jauge est écrit en clair
                        [e.reliability > 0 ? RELIABILITY[e.reliability] : null, "sm:hidden"],
                        [e.detail, ""],
                      ] as const
                    )
                      .filter(([text]) => text)
                      .map(([text, cls], j) => (
                        <span key={j} className={cls}>
                          {j > 0 && " · "}
                          {text}
                        </span>
                      ))}
                  </span>
                  {e.quote && <span className="line-clamp-2 text-xs text-muted">{e.quote}</span>}
                </div>
              </li>
            );
          })}
        </ol>
        <p className="m-0 text-xs text-subtle">
          Repérée par Pulse Vision le {dayOf(c.first_seen_at)} à {hhmm(c.first_seen_at)} · heures de Dubaï
        </p>
      </div>
    </details>
  );
}

const HIDDEN_LABEL: Record<string, string> = { promo: "promo ou bon plan", spam: "copie ou spam probable", vide: "rien à lire", source_retiree: "source retirée" };

/** Sujets suivis d'une news, dans l'ordre des sujets. */
export function topicsOf(c: Cluster, map?: TopicMap) {
  if (!map) return [];
  return (c.cluster_topics ?? []).map((x) => map.get(x.topic_id)).filter((t): t is NonNullable<typeof t> => !!t);
}

const TZ_LOCAL = "Asia/Dubai";
/** « aujourd'hui à 09:05 », « hier à 21:10 » ou « lun. 30 nov. » (heure locale d'Emmanuel) */
function readWhen(ms: number, now: number): string {
  const day = (x: number) => new Date(x).toLocaleDateString("sv-SE", { timeZone: TZ_LOCAL });
  const hm = new Date(ms).toLocaleTimeString("fr-FR", { timeZone: TZ_LOCAL, hour: "2-digit", minute: "2-digit" });
  if (day(ms) === day(now)) return `aujourd'hui à ${hm}`;
  if (day(ms) === day(now - 86_400_000)) return `hier à ${hm}`;
  return new Date(ms).toLocaleDateString("fr-FR", { timeZone: TZ_LOCAL, weekday: "short", day: "numeric", month: "short" });
}

const hostOf = (u: string | null | undefined): string | null => {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(u ?? "");
  return m ? m[1].toLowerCase().replace(/^www\./, "") : null;
};

/** Confiance (qui en parle) et durée de vie (Péremption) de la carte, sans IA */
export function signalsOf(c: Cluster, d: Info, now: number): CardSignals {
  const articles: { host: string | null; source: string }[] = [];
  for (const a of c.articles) {
    const m = a.mentions.find((x) => x.sources && x.sources.kind !== "x");
    if (!m?.sources) continue;
    const o = outletOf(a, m.sources);
    articles.push({ host: a.origin_host ? a.origin_host.toLowerCase().replace(/^www\./, "") : o.key.startsWith("site:") ? o.key.slice(5) : hostOf(a.url), source: o.key });
  }
  const xCount = Math.max(c.x_count ?? 0, d.xPosts.length);
  const trust = trustOf({ articles, xCount });
  const firstAt = Date.parse(c.published_at ?? c.first_seen_at);
  const life = lifeOf({ kind: c.kind, magnitude: "notable", firstAt, latestAt: Date.parse(c.latest_at) }, now);
  return {
    stamp: trust.stamp,
    trustLine: trust.line,
    spectre: { o: trust.officiel, p: trust.presse, a: trust.agregateur, x: trust.x },
    lifeText: lifeText(life),
    lifeRatio: life.ratio,
    expired: life.expired,
    lifeTitle: `Durée de vie d'une ${life.kindLabel} : ${Math.round(life.total)} h, relancée à chaque reprise`,
    readWhen: c.memory ? readWhen(c.memory.readAt, now) : null,
  };
}

/**
 * LA carte de news du site : la même partout (Fil, Briefing, Archives, sujets suivis, vues). Depuis le 1/12/2026,
 * c'est la carte adaptative (CarteSite) : crans Résumé, Contexte, Lecture. `size="lg"` : la news n°1 d'« À la une »,
 * ouverte d'emblée au cran Contexte.
 * `children` : ce qui suit la carte (autres épisodes de l'affaire…).
 */
export function NewsCard({
  c,
  categoryName,
  isNew,
  topics,
  size = "md",
  children,
}: {
  c: Cluster;
  categoryName?: string;
  isNew?: boolean;
  topics?: TopicMap;
  size?: "lg" | "md";
  children?: ReactNode;
}) {
  const d = describe(c);
  if (d.awaitingTranslation) return null;
  const signals = signalsOf(c, d, Date.now());
  return (
    <Dismissable clusterId={c.id}>
      <article
        data-cid={c.id}
        data-expired={signals.expired || undefined}
        style={{ "--pv-fade": signals.expired ? 0.45 : (0.55 + 0.45 * Math.min(1, signals.lifeRatio * 1.6)).toFixed(2) } as React.CSSProperties}
        className="border-b border-line py-6"
      >
        <CarteSite
          id={c.id}
          size={size}
          as={size === "lg" ? "h3" : "h2"}
          href={d.href}
          title={d.title}
          excerpt={d.excerpt}
          titleFr={c.title_fr}
          summaryFr={c.summary_fr}
          originalIsFrench={d.originalIsFrench}
          translatedFrom={d.foreignLang}
          readId={d.readable ? c.id : undefined}
          why={c.why_fr}
          longFr={c.long_fr ?? null}
          longHeads={c.long_heads ?? null}
          memory={c.memory ?? null}
          verdict={c.verdict}
          verdictReason={c.verdict_reason}
          signals={signals}
          meta={<MetaLine d={d} category={categoryName} isNew={isNew} topics={topicsOf(c, topics)} />}
          sources={<SourceDetails c={c} d={d} open />}
          note={
            c.ai_hidden && c.verdict !== 1 ? (
              <p className="m-0 text-sm text-subtle">
                Écartée par l&apos;IA : {HIDDEN_LABEL[c.ai_hidden] ?? c.ai_hidden}. Clique « Plus comme ça » si elle mérite sa place.
              </p>
            ) : null
          }
        >
          {children}
        </CarteSite>
      </article>
    </Dismissable>
  );
}
