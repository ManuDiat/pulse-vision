/**
 * Bloc « Vues utiles » de la page d'un sujet suivi : quelques vues ouvertes directement
 * filtrées sur le sujet, sur 7 jours (voir src/lib/topicviews.ts).
 */
import Link from "next/link";
import { TopicViewIcon } from "@/components/Icons";
import { viewHref } from "@/lib/viewdata";
import { TOPIC_GROUPS, TOPIC_PERIOD, TOPIC_VIEWS, TOPIC_VIEWS_SHOWN, type TopicView } from "@/lib/topicviews";
import type { Topic } from "@/lib/topics";

const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";

function hrefOf(v: TopicView, topic: Topic) {
  if (v.slug === "frise") return `/frise?sujet=${encodeURIComponent(topic.slug)}`;
  return viewHref({ periode: TOPIC_PERIOD, suivi: topic.slug }, v.slug);
}

function Card({ v, topic }: { v: TopicView; topic: Topic }) {
  return (
    <li className="min-w-[200px] snap-start sm:min-w-0">
      <Link
        href={hrefOf(v, topic)}
        className="flex h-full flex-col gap-1.5 rounded-[10px] border border-line bg-raised p-3 transition-colors hover:border-accent/50 motion-reduce:transition-none"
      >
        <span className="flex items-center gap-2 font-serif text-base/5 font-semibold text-fg">
          <TopicViewIcon name={v.icon} className="text-accent" />
          {v.name}
        </span>
        <span className="text-[13px]/[18px] text-muted">{v.blurb.replaceAll("{s}", () => topic.name)}</span>
        <span className="mt-auto pt-0.5 text-xs text-subtle">{TOPIC_GROUPS[v.group]}</span>
      </Link>
    </li>
  );
}

const list = "m-0 flex list-none snap-x snap-mandatory gap-2 overflow-x-auto p-0 pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-4";

export function TopicViews({ topic, count }: { topic: Topic; count: number | null }) {
  const shown = TOPIC_VIEWS.slice(0, TOPIC_VIEWS_SHOWN);
  const more = TOPIC_VIEWS.slice(TOPIC_VIEWS_SHOWN);
  return (
    <section aria-labelledby="vues-utiles" className="flex flex-col gap-3 rounded-[14px] border border-line bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="vues-utiles" className="m-0 font-sans text-[17px] font-semibold">
          Vues utiles sur {topic.name}
        </h2>
        <span className="text-[13px] text-subtle">
          {count !== null ? `${count} news sur 7 jours · ` : ""}déjà filtrées sur ce sujet
        </span>
      </div>
      <ul className={list}>
        {shown.map((v) => (
          <Card key={v.slug} v={v} topic={topic} />
        ))}
      </ul>
      <details className="group flex flex-col gap-2">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-sm [&::-webkit-details-marker]:hidden">
          <span className={link}>
            <span className="group-open:hidden">Voir les {more.length} autres vues utiles</span>
            <span className="hidden group-open:inline">Masquer les autres vues</span>
          </span>
        </summary>
        <ul className={`${list} mt-2`}>
          {more.map((v) => (
            <Card key={v.slug} v={v} topic={topic} />
          ))}
        </ul>
      </details>
      <p className="m-0 text-sm">
        <Link href={`/vues?suivi=${encodeURIComponent(topic.slug)}`} className={link}>
          Ouvrir toutes les vues sur {topic.name}
        </Link>
      </p>
    </section>
  );
}
