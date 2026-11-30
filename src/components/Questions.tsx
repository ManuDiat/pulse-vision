import Link from "next/link";
import { viewHref } from "@/lib/viewdata";
import { STATUS_LABEL, progressLabel, type Question } from "@/lib/questions";

/**
 * Idée 14 : une carte par question suivie (maquette 14). État écrit par l'IA de notation, dernier élément,
 * ce qui reste ouvert, et l'historique des news qui ont fait avancer la question.
 */

/** La loupe cherche sur 7 jours de publication ; un apport peut arriver jusqu'à un jour après la news : lien sur 6 jours */
const LINK_DAYS = 6;
const day = (ms: number) => new Date(ms).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short" });

function StatusChip({ q }: { q: Question }) {
  const tone =
    q.status === "repondue"
      ? "border-[#7BC796]/60 bg-[#7BC796]/10 text-[#A6DDB8]"
      : q.status === "partielle"
        ? "border-accent/50 bg-accent-soft text-accent-fg"
        : "border-line-strong text-body";
  return <span className={`inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-semibold ${tone}`}>{STATUS_LABEL[q.status]}</span>;
}

export function QuestionCard({ q, compact = false, children }: { q: Question; compact?: boolean; children?: React.ReactNode }) {
  const linkSince = Date.now() - LINK_DAYS * 86400_000;
  return (
    <article className="flex flex-col gap-2 rounded-xl border border-line bg-card px-5 py-4">
      <h3 className={`m-0 font-serif ${compact ? "text-base/6" : "text-lg/7"} font-semibold text-fg`}>{q.text}</h3>
      <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
        <StatusChip q={q} />
        <span>{progressLabel(q)}</span>
        {q.waiting > 0 && <span>{q.waiting} news en attente du prochain tri</span>}
      </p>
      {q.summary ? (
        <p className="m-0 text-sm text-body">
          <span className="text-subtle">Où en est la réponse : </span>
          {q.summary}
        </p>
      ) : (
        <p className="m-0 text-sm text-muted">Aucune news n&apos;a encore fait avancer cette question.</p>
      )}
      {q.open && (
        <p className="m-0 text-sm text-muted">
          <span className="text-subtle">Reste ouvert : </span>
          {q.open}
        </p>
      )}
      {!compact && q.hits.length > 0 && (
        <details className="group border-t border-line pt-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm text-accent [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">
              {q.hitCount} news liée{q.hitCount > 1 ? "s" : ""} · voir l&apos;historique
            </span>
            <span className="hidden group-open:inline">Masquer l&apos;historique</span>
          </summary>
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {q.hits.map((h) => (
              <li key={h.clusterId} className="flex gap-3 text-sm">
                <span className="w-14 shrink-0 text-xs text-subtle tabular-nums">{day(h.at)}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-body">{h.contribution}</span>
                  {h.title && h.at >= linkSince && (
                    <Link href={viewHref({ periode: "7j" }, "loupe", { news: h.clusterId })} className="text-xs text-accent hover:underline">
                      {h.title}
                    </Link>
                  )}
                  {h.title && h.at < linkSince && <span className="text-xs text-subtle">{h.title}</span>}
                </span>
              </li>
            ))}
          </ol>
          {q.hitCount > q.hits.length && <p className="m-0 pt-2 text-xs text-subtle">{q.hits.length} plus récentes sur {q.hitCount}.</p>}
        </details>
      )}
      {children}
    </article>
  );
}
