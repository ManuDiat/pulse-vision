import { LangText } from "./ReadLang";
import { describe, ago, type Cluster } from "./NewsCard";
import { MAGNITUDE_LABEL, type Magnitude } from "@/lib/magnitude";
import type { ReactNode } from "react";
import { IconChevron } from "./Icons";
import { Dismissable } from "./Dismissable";

const TONE: Record<Magnitude, { text: string; on: number }> = {
  majeure: { text: "text-accent", on: 3 },
  notable: { text: "text-body", on: 2 },
  mineure: { text: "text-subtle", on: 1 },
};

/** Jauge à trois crans : majeure (3), notable (2), mineure (1) */
export function MagnitudeBadge({ m }: { m: Magnitude }) {
  const t = TONE[m];
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide ${t.text}`}>
      <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <rect key={i} x={i * 5} y={6 - i * 3} width="4" height={6 + i * 3} rx="1" className={i < t.on ? "fill-current" : "fill-line-strong"} />
        ))}
      </svg>
      {MAGNITUDE_LABEL[m]}
    </span>
  );
}

/** Titre d'étage du fil hiérarchisé */
export function TierTitle({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <h2 className="m-0 mb-1 flex items-center gap-3 text-xs font-semibold uppercase tracking-widest text-subtle after:h-px after:flex-1 after:bg-line">
      {children}
      {note && <span className="font-normal normal-case tracking-normal">{note}</span>}
    </h2>
  );
}

/**
 * Une ligne d'« En bref » : heure, titre, source principale.
 * Avec children (la carte complète), un clic sur la ligne la déplie : votes, scores, sources.
 */
/** `anchor` : pose l'ancre #n-<id> (liens de la carte en ronds vers la news) */
export function BriefRow({ c, children, anchor }: { c: Cluster; children?: ReactNode; anchor?: boolean }) {
  const id = anchor ? `n-${c.id}` : undefined;
  const d = describe(c);
  // Source étrangère pas encore traduite : rien plutôt que le texte d'origine
  if (d.awaitingTranslation) return null;
  const href = d.href;
  const label = (
    <>
      <span className="w-14 shrink-0 text-xs tabular-nums text-subtle">{ago(c.published_at ?? c.first_seen_at)}</span>
      <span className="min-w-0 flex-1 text-[15px] text-body group-hover:text-fg group-hover/brief:text-fg"><LangText vo={d.title} fr={d.originalIsFrench ? d.title : c.title_fr} /></span>
      {d.mainSource && (
        <span className="hidden shrink-0 whitespace-nowrap text-xs text-subtle sm:inline">
          {d.mainSource}
          {c.source_count > 1 ? ` +${c.source_count - 1}` : ""}
        </span>
      )}
    </>
  );
  if (children)
    return (
      <Dismissable clusterId={c.id} className="last:border-b-0">
      <details id={id} data-cid={c.id} className="group/brief scroll-mt-24 border-b border-line last:border-b-0">
        <summary className="flex cursor-pointer list-none items-baseline gap-3 py-2.5 [&::-webkit-details-marker]:hidden">
          {label}
          <IconChevron size={14} className="shrink-0 self-center text-subtle transition group-open/brief:rotate-180" />
        </summary>
        <div className="border-t border-line/60 pb-3 [&>article]:border-b-0 [&>article]:pb-3 [&>article]:pt-3">{children}</div>
      </details>
      </Dismissable>
    );
  return href ? (
    <a id={id} href={href} data-cid={c.id} target="_blank" rel="noopener noreferrer" className="group flex items-baseline gap-3 border-b border-line py-2.5 last:border-b-0">
      {label}
      <span className="sr-only">(nouvel onglet)</span>
    </a>
  ) : (
    <div id={id} data-cid={c.id} className="flex items-baseline gap-3 border-b border-line py-2.5 last:border-b-0">{label}</div>
  );
}
