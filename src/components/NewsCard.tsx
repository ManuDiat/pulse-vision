import { CardText } from "./CardText";
import { FeedbackButtons } from "./FeedbackButtons";

type Mention = {
  discussion_url: string | null;
  sources: { name: string; reliability: number; kind: string } | null;
};

/** Colonnes à lire pour afficher une carte. */
export const CLUSTER_SELECT =
  "id, title, title_fr, summary_fr, why_fr, category, relevance, popularity, source_count, published_at, first_seen_at, latest_at, scored_at, verdict, articles(url, excerpt, mentions(discussion_url, sources(name, reliability, kind)))";

export type Article = { url: string; excerpt: string | null; mentions: Mention[] };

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
  articles: Article[];
};

const safeHref = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : undefined);

/** Extrait d'origine : le premier non vide parmi les articles, raccourci. */
function excerptOf(articles: Article[]): string | null {
  const raw = articles.map((a) => a.excerpt?.trim()).find((e) => e && e.length > 20);
  if (!raw) return null;
  return raw.length > 320 ? `${raw.slice(0, 320).replace(/\s+\S*$/, "")}…` : raw;
}

function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 60) return `${Math.max(min, 1)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} j`;
}

const TRENDING_KINDS = new Set(["github", "hf_models"]);

const RELIABILITY = ["", "Très peu fiable", "Peu fiable", "Moyenne", "Fiable", "Très fiable"];
const RELIABILITY_COLOR = ["", "text-rose-400", "text-orange-400", "text-yellow-300", "text-emerald-400", "text-emerald-300"];

/** Chaud : repris par au moins 3 sources, sujet apparu il y a moins de 24 h. */
const HOT_SOURCES = 3;
const HOT_HOURS = 24;

type SourceLink = { name: string; url: string; reliability: number; discussion: string | null };

/** Ce qu'on affiche d'un sujet, partagé entre le fil et le Briefing. */
export function describe(c: Cluster) {
  const main = c.articles[0];
  // Une entrée par source, avec le lien de l'article qu'elle a publié
  const bySource = new Map<string, SourceLink>();
  for (const a of c.articles) {
    for (const m of a.mentions) {
      if (!m.sources || bySource.has(m.sources.name)) continue;
      bySource.set(m.sources.name, { name: m.sources.name, url: a.url, reliability: m.sources.reliability, discussion: m.discussion_url });
    }
  }
  const sources = [...bySource.values()].sort((x, y) => y.reliability - x.reliability);
  // Uniquement vu dans les tendances GitHub / Hugging Face : on date l'entrée en tendance
  const kinds = c.articles.flatMap((a) => a.mentions.map((m) => m.sources?.kind));
  const trendingOnly = kinds.length > 0 && kinds.every((k) => k && TRENDING_KINDS.has(k));
  const published = c.published_at ?? c.first_seen_at;
  const when = trendingOnly
    ? `En tendance depuis ${ago(c.first_seen_at)}`
    : Math.abs(new Date(c.latest_at).getTime() - new Date(published).getTime()) > 3600_000
      ? `Dernière reprise il y a ${ago(c.latest_at)}`
      : `Publié il y a ${ago(published)}`;
  const hot = c.source_count >= HOT_SOURCES && Date.now() - new Date(published).getTime() < HOT_HOURS * 3600_000;
  const names = sources.map((x) => x.name);
  const sourceLine = names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
  return { href: safeHref(main?.url), excerpt: excerptOf(c.articles), sources, when, hot, sourceLine };
}

export function Badges({ hot, isNew }: { hot: boolean; isNew?: boolean }) {
  return (
    <>
      {hot && (
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-semibold text-accent-fg" title="Reprise par au moins 3 sources en moins de 24 h">
          Chaud
        </span>
      )}
      {isNew && <span className="rounded-full bg-fresh-soft px-2.5 py-0.5 font-semibold text-fresh">Nouveau</span>}
    </>
  );
}

/** Ligne d'infos : badges puis éléments séparés par des points. */
export function MetaLine({ hot, isNew, parts }: { hot: boolean; isNew?: boolean; parts: (React.ReactNode | null | undefined | false)[] }) {
  const items = parts.filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      <Badges hot={hot} isNew={isNew} />
      {items.map((x, i) => (
        <span key={i} className="flex items-center gap-x-2">
          {i > 0 && <span aria-hidden="true">·</span>}
          {x}
        </span>
      ))}
    </div>
  );
}

export function NewsCard({ c, categoryName, isNew }: { c: Cluster; categoryName?: string; isNew?: boolean }) {
  const d = describe(c);
  const discussions = d.sources.filter((s) => safeHref(s.discussion));

  return (
    <article className="border-b border-line py-6">
      <CardText
        href={d.href}
        title={c.title}
        excerpt={d.excerpt}
        titleFr={c.title_fr}
        summaryFr={c.summary_fr}
        why={c.why_fr}
        whyOnlyInFr
        meta={
          <MetaLine
            hot={d.hot}
            isNew={isNew}
            parts={[
              categoryName && <span className="font-semibold text-accent">{categoryName}</span>,
              d.when,
              d.sourceLine,
              !c.scored_at && <span className="italic text-subtle">résumé en attente</span>,
            ]}
          />
        }
      >
        <span>
          Pertinence <strong className="font-semibold text-fg tabular-nums">{c.relevance ?? "–"}</strong>
        </span>
        <span>
          Popularité <strong className="font-semibold text-fg tabular-nums">{c.popularity}</strong>
        </span>
        <details className="group">
          <summary className="flex min-h-9 cursor-pointer list-none items-center text-muted hover:text-fg">Sources et détails</summary>
          <ul className="mt-2 space-y-1.5 text-[13px]">
            {d.sources.map((s) => (
              <li key={s.name} className="flex flex-wrap gap-x-2">
                <a href={safeHref(s.url)} target="_blank" rel="noreferrer noopener" className="text-fg hover:text-accent-fg">
                  {s.name}
                </a>
                {s.reliability > 0 && <span className={RELIABILITY_COLOR[s.reliability]}>{RELIABILITY[s.reliability]}</span>}
              </li>
            ))}
            {discussions.slice(0, 3).map((s) => (
              <li key={`d-${s.name}`}>
                <a href={safeHref(s.discussion)} target="_blank" rel="noreferrer noopener" className="text-muted hover:text-fg">
                  Discussion sur {s.name}
                </a>
              </li>
            ))}
          </ul>
        </details>
        <span className="ml-auto">
          <FeedbackButtons clusterId={c.id} verdict={c.verdict} />
        </span>
      </CardText>
    </article>
  );
}
