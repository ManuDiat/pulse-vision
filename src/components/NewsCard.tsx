import { CardText } from "./CardText";
import { FeedbackButtons } from "./FeedbackButtons";
import { ScoreBars } from "./ScoreBars";
import { isFrench } from "@/lib/lang";
import Link from "next/link";
import { IconChevron, IconClock, IconFollow, IconHot, IconKeyDate, IconNew, IconSocial, IconSources } from "./Icons";
import type { TopicMap } from "@/lib/topics";

type Mention = {
  discussion_url: string | null;
  sources: { name: string; reliability: number; kind: string } | null;
};

/** Colonnes à lire pour afficher une carte. */
export const CLUSTER_SELECT =
  "id, title, title_fr, summary_fr, why_fr, category, relevance, popularity, source_count, published_at, first_seen_at, latest_at, scored_at, verdict, verdict_reason, kind, ai_hidden, x_count, x_views, x_only, articles(id, url, title, excerpt, published_at, mentions(discussion_url, sources(name, reliability, kind)), x_posts(views, likes, reposts, quotes, posted_at)), cluster_topics(topic_id)";

type XStats = { views: number | null; likes: number; reposts: number; quotes: number; posted_at?: string | null };
export type Article = { id: number; url: string; title: string; excerpt: string | null; published_at: string | null; mentions: Mention[]; x_posts?: XStats[] };

export type Cluster = {
  id: number;
  title: string;
  title_fr: string | null;
  summary_fr: string | null;
  why_fr: string | null;
  category: string | null;
  relevance: number | null;
  popularity: number;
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

const RELIABILITY = ["", "Très peu fiable", "Peu fiable", "Moyenne", "Fiable", "Très fiable"];
const RELIABILITY_COLOR = ["", "text-rose-300", "text-orange-300", "text-yellow-200", "text-emerald-300", "text-emerald-200"];

/** Chaud : repris par au moins 3 sources, sujet apparu il y a moins de 24 h. */
/** « Chaud » : popularité ≥ 50, soit au moins 3 rédactions, ou 2 avec une vraie discussion (Hacker News…) */
const HOT_POPULARITY = 50;
const HOT_HOURS = 24;
/** En dessous, une publication plus récente n'est pas comptée comme une reprise. */
const RELAY_MIN_MS = 3600_000;

type SourceLink = { name: string; url: string; reliability: number; discussion: string | null };

/**
 * Ce qu'on affiche d'un sujet, partagé entre le fil et le Briefing.
 * L'article principal est le premier enregistré : il fournit le lien, la source principale,
 * l'extrait et la langue d'origine.
 */
export function describe(c: Cluster) {
  const articles = [...c.articles].sort((a, b) => a.id - b.id);
  const main = articles[0];
  const bySource = new Map<string, SourceLink>();
  for (const a of articles) {
    for (const m of a.mentions) {
      if (!m.sources || bySource.has(m.sources.name)) continue;
      bySource.set(m.sources.name, { name: m.sources.name, url: a.url, reliability: m.sources.reliability, discussion: m.discussion_url });
    }
  }
  const sources = [...bySource.values()];
  const mainSource = main?.mentions.find((m) => m.sources)?.sources?.name ?? sources[0]?.name ?? null;
  const others = sources.length - (mainSource ? 1 : 0);

  const kinds = articles.flatMap((a) => a.mentions.map((m) => m.sources?.kind));
  const trending = kinds.length > 0 && kinds.every((k) => k && TRENDING_KINDS.has(k));
  const firstAt = c.published_at ?? c.first_seen_at;
  const relayed = new Date(c.latest_at).getTime() - new Date(firstAt).getTime() > RELAY_MIN_MS;
  const hot = c.source_count >= 2 && c.popularity >= HOT_POPULARITY && Date.now() - new Date(firstAt).getTime() < HOT_HOURS * 3600_000;
  const excerpt = cleanExcerpt(main?.excerpt, c.title) ?? cleanExcerpt(articles.find((a) => cleanExcerpt(a.excerpt, a.title))?.excerpt, c.title);
  const xPosts = xPostsOf(articles);
  const xCount = Math.max(c.x_count ?? 0, xPosts.length);
  const xViews = Math.max(c.x_views ?? 0, xPosts.reduce((t, p) => t + (p.views ?? 0), 0));

  return {
    href: safeHref(main?.url),
    excerpt,
    originalIsFrench: isFrench(c.title),
    sources: [...sources].sort((x, y) => y.reliability - x.reliability),
    mainSource,
    others,
    hot,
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
      {d.mainSource && (
        <span>
          {d.mainSource}
          {d.others > 0 && <span className="text-subtle"> +{d.others}</span>}
        </span>
      )}
      {d.x && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={d.xOnly ? "Post X sans article de presse" : "Posts X qui parlent de cette news"}>
          <IconSocial size={14} className="text-subtle" />
          {d.x}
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

/** Panneau repliable : toutes les sources (avec leur fiabilité), discussions et dates. */
export function SourceDetails({ c, d }: { c: Cluster; d: Info }) {
  const discussions = d.sources.filter((s) => !s.name.startsWith("X · ") && safeHref(s.discussion)); // un post X est déjà listé, avec ses chiffres
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <details className="group text-sm">
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
        <IconSources size={16} />
        {d.sources.length > 1 ? `${d.sources.length} sources` : "Source"} et détails
        <IconChevron size={14} className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="mt-3 grid gap-4 rounded-xl border border-line bg-bg/60 p-4 sm:grid-cols-2">
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {d.sources.filter((s) => !s.name.startsWith("X · ")).map((s) => (
            <li key={s.name} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <a href={safeHref(s.url)} target="_blank" rel="noreferrer noopener" className="text-fg underline-offset-4 hover:underline">
                {s.name}
              </a>
              {s.reliability > 0 && <span className={`text-xs ${RELIABILITY_COLOR[s.reliability]}`}>{RELIABILITY[s.reliability]}</span>}
            </li>
          ))}
          {d.xPosts.slice(0, 3).map((x) => (
            <li key={`x-${x.url}`} className="flex flex-col gap-0.5">
              <a href={safeHref(x.url)} target="_blank" rel="noreferrer noopener" className="text-fg underline-offset-4 hover:underline">
                Sur X, {x.name}
              </a>
              <span className="text-xs text-subtle">
                {x.posted_at && <time dateTime={x.posted_at}>{fmt(x.posted_at)} · </time>}
                {[x.views != null && `${fmtCount(x.views)} vues`, `${fmtCount(x.likes)} j'aime`, `${fmtCount(x.reposts)} partages`].filter(Boolean).join(" · ")}
              </span>
              {d.xPosts.length > 1 && <span className="line-clamp-2 text-xs text-muted">{x.text}</span>}
            </li>
          ))}
          {discussions.slice(0, 3).map((s) => (
            <li key={`d-${s.name}`}>
              <a href={safeHref(s.discussion)} target="_blank" rel="noreferrer noopener" className="text-muted underline-offset-4 hover:text-fg hover:underline">
                Discussion sur {s.name}
              </a>
            </li>
          ))}
        </ul>
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-muted">
          {c.published_at && (
            <>
              <dt>Publié</dt>
              <dd className="m-0 text-fg"><time dateTime={c.published_at}>{fmt(c.published_at)}</time></dd>
            </>
          )}
          <dt>Repéré</dt>
          <dd className="m-0 text-fg"><time dateTime={c.first_seen_at}>{fmt(c.first_seen_at)}</time></dd>
          {d.relayed && (
            <>
              <dt>Dernière reprise</dt>
              <dd className="m-0 text-fg"><time dateTime={c.latest_at}>{fmt(c.latest_at)}</time></dd>
            </>
          )}
          <dt>Pertinence</dt>
          <dd className="m-0 text-fg">{c.relevance ?? "non évaluée"}{c.relevance !== null && "/100, pour toi"}</dd>
          <dt>Popularité</dt>
          <dd className="m-0 text-fg">{c.popularity}/100, sources et votes</dd>
        </dl>
      </div>
    </details>
  );
}

const HIDDEN_LABEL: Record<string, string> = { promo: "promo ou bon plan", spam: "copie ou spam probable", vide: "rien à lire" };

/** Bas de carte commun : scores, sources et avis, sur une ligne quand la place le permet. */
export function CardFooter({ c, d, details = true }: { c: Cluster; d: Info; details?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <ScoreBars relevance={c.relevance} popularity={c.popularity} />
        <FeedbackButtons clusterId={c.id} verdict={c.verdict} reason={c.verdict_reason}>
            <Link
              href={`/frise?ajout=${c.id}#ajout`}
              title="Garder cette news dans la frise des dates clés"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm text-muted transition-colors hover:border-control hover:text-fg motion-reduce:transition-none"
            >
              <IconKeyDate size={16} />
              Date clé
            </Link>
          </FeedbackButtons>
      </div>
      {c.ai_hidden && c.verdict !== 1 && (
        <p className="m-0 text-sm text-subtle">
          Écartée par l&apos;IA : {HIDDEN_LABEL[c.ai_hidden] ?? c.ai_hidden}. Clique « Intéressant » si elle mérite sa place.
        </p>
      )}
      {details && <SourceDetails c={c} d={d} />}
    </div>
  );
}

/** Sujets suivis d'une news, dans l'ordre des sujets. */
export function topicsOf(c: Cluster, map?: TopicMap) {
  if (!map) return [];
  return (c.cluster_topics ?? []).map((x) => map.get(x.topic_id)).filter((t): t is NonNullable<typeof t> => !!t);
}

export function NewsCard({ c, categoryName, isNew, topics }: { c: Cluster; categoryName?: string; isNew?: boolean; topics?: TopicMap }) {
  const d = describe(c);
  return (
    <article className="border-b border-line py-6">
      <CardText
        href={d.href}
        title={c.title}
        excerpt={d.excerpt}
        titleFr={c.title_fr}
        summaryFr={c.summary_fr}
        originalIsFrench={d.originalIsFrench}
        why={c.why_fr}
        whyMode="fr"
        compact
        meta={<MetaLine d={d} category={categoryName} isNew={isNew} topics={topicsOf(c, topics)} />}
      >
        <CardFooter c={c} d={d} />
      </CardText>
    </article>
  );
}
