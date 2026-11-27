import { FeedbackButtons } from "./FeedbackButtons";

export type Article = {
  url: string;
  title: string;
  discussion_url: string | null;
  points: number;
  comments: number;
  sources: { name: string; reliability: number } | null;
};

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
  scored_at: string | null;
  articles: Article[];
  feedback: { verdict: number } | null;
};

function timeAgo(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 60) return `il y a ${Math.max(min, 1)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
}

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

export function NewsCard({ c, categoryName }: { c: Cluster; categoryName?: string }) {
  const main = c.articles[0];
  const reliability = Math.max(0, ...c.articles.map((a) => a.sources?.reliability ?? 0));
  const sourceNames = [...new Set(c.articles.map((a) => a.sources?.name).filter(Boolean))] as string[];
  const discussion = c.articles.find((a) => a.discussion_url);
  const disliked = c.feedback?.verdict === -1;

  return (
    <article
      className={`rounded-xl border border-neutral-900 bg-neutral-900/40 p-4 transition hover:border-neutral-800 ${disliked ? "opacity-45" : ""}`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
        {categoryName && (
          <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-violet-300">{categoryName}</span>
        )}
        <span>{timeAgo(c.published_at ?? c.first_seen_at)}</span>
        {reliability > 0 && (
          <span className={RELIABILITY_COLOR[reliability]} title="Fiabilité de la meilleure source">
            ● {RELIABILITY[reliability]}
          </span>
        )}
        {c.source_count > 1 && (
          <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-sky-300">
            Repris par {c.source_count} sources
          </span>
        )}
        {!c.scored_at && <span className="italic">en attente de résumé</span>}
      </div>

      <h2 className="text-base font-semibold leading-snug">
        <a href={main?.url} target="_blank" rel="noreferrer" className="hover:text-violet-300">
          {c.title_fr || c.title}
        </a>
      </h2>
      {c.summary_fr && <p className="mt-1.5 text-sm leading-relaxed text-neutral-300">{c.summary_fr}</p>}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Meter label="Pertinence" value={c.relevance} color="bg-violet-500" />
          <Meter label="Popularité" value={c.popularity} color="bg-amber-500" />
        </div>
        <FeedbackButtons clusterId={c.id} verdict={c.feedback?.verdict ?? null} />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
        {sourceNames.slice(0, 6).map((n) => {
          const a = c.articles.find((x) => x.sources?.name === n)!;
          return (
            <a key={n} href={a.url} target="_blank" rel="noreferrer" className="hover:text-neutral-300">
              {n}
            </a>
          );
        })}
        {sourceNames.length > 6 && <span>+{sourceNames.length - 6}</span>}
        {discussion && (
          <a href={discussion.discussion_url!} target="_blank" rel="noreferrer" className="hover:text-neutral-300">
            💬 discussion
          </a>
        )}
      </div>
    </article>
  );
}
