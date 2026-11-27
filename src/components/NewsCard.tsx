import { CardText } from "./CardText";
import { FeedbackButtons } from "./FeedbackButtons";

type Mention = {
  discussion_url: string | null;
  sources: { name: string; reliability: number; kind: string } | null;
};

/** Colonnes à lire pour afficher une carte. */
export const CLUSTER_SELECT =
  "id, title, title_fr, summary_fr, category, relevance, popularity, source_count, published_at, first_seen_at, latest_at, scored_at, verdict, articles(url, excerpt, mentions(discussion_url, sources(name, reliability, kind)))";

export type Article = { url: string; excerpt: string | null; mentions: Mention[] };

export type Cluster = {
  id: number;
  title: string;
  title_fr: string | null;
  summary_fr: string | null;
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

function Meter({ label, value, color }: { label: string; value: number | null; color: string }) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-neutral-400" title={`${label} : ${value ?? "à venir"}/100`}>
      <span>{label}</span>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-neutral-800">
        <div className={`h-full ${color}`} style={{ width: `${value ?? 0}%` }} />
      </div>
      <span className="w-6 tabular-nums text-neutral-300">{value ?? "–"}</span>
    </div>
  );
}

const RELIABILITY = ["", "Très peu fiable", "Peu fiable", "Moyenne", "Fiable", "Très fiable"];
const RELIABILITY_COLOR = ["", "text-rose-400", "text-orange-400", "text-yellow-300", "text-emerald-400", "text-emerald-300"];

/** Chaud : repris par au moins 3 plateformes, sujet apparu il y a moins de 24 h. */
const HOT_SOURCES = 3;
const HOT_HOURS = 24;

export function NewsCard({ c, categoryName, isNew }: { c: Cluster; categoryName?: string; isNew?: boolean }) {
  const main = c.articles[0];
  // Une entrée par source, avec le lien de l'article qu'elle a publié
  const bySource = new Map<string, { url: string; reliability: number; discussion: string | null }>();
  for (const a of c.articles) {
    for (const m of a.mentions) {
      if (!m.sources || bySource.has(m.sources.name)) continue;
      bySource.set(m.sources.name, { url: a.url, reliability: m.sources.reliability, discussion: m.discussion_url });
    }
  }
  const sources = [...bySource];
  const reliability = Math.max(0, ...sources.map(([, s]) => s.reliability));
  const discussions = sources.filter(([, s]) => safeHref(s.discussion));
  // Uniquement vu dans les tendances GitHub / Hugging Face : on date l'entrée en tendance
  const kinds = c.articles.flatMap((a) => a.mentions.map((m) => m.sources?.kind));
  const trendingOnly = kinds.length > 0 && kinds.every((k) => k && TRENDING_KINDS.has(k));
  const when = trendingOnly
    ? `en tendance depuis ${ago(c.first_seen_at)}`
    : `il y a ${ago(c.published_at ?? c.first_seen_at)}`;

  const hot =
    c.source_count >= HOT_SOURCES &&
    Date.now() - new Date(c.published_at ?? c.first_seen_at).getTime() < HOT_HOURS * 3600_000;

  return (
    <article className="rounded-xl border border-neutral-900 bg-neutral-900/40 p-4 transition hover:border-neutral-800">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
        {isNew && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300">Nouveau</span>}
        {hot && (
          <span className="rounded-full bg-orange-500/15 px-2 py-0.5 font-medium text-orange-300" title="Reprise par plusieurs sources en moins de 24 h">
            🔥 Chaud
          </span>
        )}
        {categoryName && <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-violet-300">{categoryName}</span>}
        <span>{when}</span>
        {reliability > 0 && (
          <span className={RELIABILITY_COLOR[reliability]} title="Fiabilité de la meilleure source">
            ● {RELIABILITY[reliability]}
          </span>
        )}
        {c.source_count > 1 && (
          <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-sky-300">Repris par {c.source_count} sources</span>
        )}
        {!c.scored_at && <span className="italic">en attente de résumé</span>}
      </div>

      <CardText
        href={safeHref(main?.url)}
        title={c.title}
        excerpt={excerptOf(c.articles)}
        titleFr={c.title_fr}
        summaryFr={c.summary_fr}
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Meter label="Pertinence" value={c.relevance} color="bg-violet-500" />
          <Meter label="Popularité" value={c.popularity} color="bg-amber-500" />
        </div>
        <FeedbackButtons clusterId={c.id} verdict={c.verdict} />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
        {sources.slice(0, 6).map(([name, s]) => (
          <a key={name} href={safeHref(s.url)} target="_blank" rel="noreferrer noopener" className="hover:text-neutral-300">
            {name}
          </a>
        ))}
        {sources.length > 6 && <span>+{sources.length - 6}</span>}
        {discussions.slice(0, 2).map(([name, s]) => (
          <a key={`d-${name}`} href={safeHref(s.discussion)} target="_blank" rel="noreferrer noopener" className="hover:text-neutral-300">
            💬 {name}
          </a>
        ))}
      </div>
    </article>
  );
}
