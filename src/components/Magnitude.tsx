import { describe, ago, type Cluster } from "./NewsCard";
import { MAGNITUDE_LABEL, type Magnitude } from "@/lib/magnitude";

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

/** Une ligne d'« En bref » : heure, titre, source principale */
export function BriefRow({ c }: { c: Cluster }) {
  const d = describe(c);
  // Source étrangère pas encore traduite : rien plutôt que le texte d'origine
  if (d.awaitingTranslation) return null;
  const href = d.href;
  const label = (
    <>
      <span className="w-14 shrink-0 text-xs tabular-nums text-subtle">{ago(c.published_at ?? c.first_seen_at)}</span>
      <span className="min-w-0 flex-1 text-[15px] text-body group-hover:text-fg">{d.title}</span>
      {d.mainSource && (
        <span className="hidden shrink-0 whitespace-nowrap text-xs text-subtle sm:inline">
          {d.mainSource}
          {c.source_count > 1 ? ` +${c.source_count - 1}` : ""}
        </span>
      )}
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="group flex items-baseline gap-3 border-b border-line py-2.5 last:border-b-0">
      {label}
      <span className="sr-only">(nouvel onglet)</span>
    </a>
  ) : (
    <div className="flex items-baseline gap-3 border-b border-line py-2.5 last:border-b-0">{label}</div>
  );
}
