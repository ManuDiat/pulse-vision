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

/** En dessous de cet âge, une news sans reprise est « nouvelle » : on ne lui donne pas une popularité de 0 */
const NEW_HOURS = 6;

export function ScoreBars({ relevance, popularity, pickups, firstAt }: { relevance: number | null; popularity: number; pickups?: number | null; firstAt?: string }) {
  const age = firstAt === undefined ? null : Date.now() - new Date(firstAt).getTime();
  const fresh = pickups === 0 && age !== null && age >= 0 && age < NEW_HOURS * 3600_000;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <Bar label="Pertinence" value={relevance} fill="bg-accent" />
      {fresh && popularity < 20 ? (
        <div className="flex items-center gap-2" title="Popularité : pas encore reprise par d'autres rédactions, elle vient d'apparaître">
          <span className="text-[13px] text-muted">Popularité</span>
          <span className="text-[13px] text-subtle">nouvelle, pas encore reprise</span>
        </div>
      ) : (
        <Bar label="Popularité" value={popularity} fill="bg-muted" />
      )}
    </div>
  );
}
