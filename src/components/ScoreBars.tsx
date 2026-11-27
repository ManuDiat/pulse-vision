/** Deux barres sur la même échelle 0-100 : la pertinence (pour toi) et la popularité (reprise). */
const level = (v: number) => (v >= 70 ? "élevée" : v >= 40 ? "moyenne" : "faible");

function Bar({ label, value, fill }: { label: string; value: number | null; fill: string }) {
  return (
    <div className="flex items-center gap-2" title={value === null ? `${label} : non évaluée` : `${label} : ${value}/100`}>
      <span className="text-[13px] text-muted">{label}</span>
      {value === null ? (
        <span className="text-[13px] italic text-subtle">non évaluée</span>
      ) : (
        <>
          <span
            className="relative h-1.5 w-20 overflow-hidden rounded-full bg-line-strong"
            role="meter"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
            aria-valuetext={`${label} ${level(value)}, ${value} sur 100`}
          >
            <span className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: `${Math.max(4, value)}%` }} />
          </span>
          <span className="text-[13px] tabular-nums text-fg">
            {value} <span className="text-subtle">· {level(value)}</span>
          </span>
        </>
      )}
    </div>
  );
}

export function ScoreBars({ relevance, popularity }: { relevance: number | null; popularity: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <Bar label="Pertinence" value={relevance} fill="bg-accent" />
      <Bar label="Popularité" value={popularity} fill="bg-muted" />
    </div>
  );
}
