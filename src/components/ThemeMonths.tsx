import { CategoryIcon } from "./Icons";

/** counts[i] : news du mois i ; null = mois sans données (avant la collecte, ou trou), à ne pas lire comme zéro */
export type ThemeMonthRow = { slug: string; name: string; counts: (number | null)[] };

const monthLabel = (iso: string, opts: Intl.DateTimeFormatOptions = { month: "short" }) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", ...opts });
const daysIn = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate();

/**
 * Tendances longues : news par thème et par mois, une petite ligne de barres par thème (même échelle pour tous).
 * Le mois en cours, incomplet, est en clair ; un mois sans données est un trait pointillé.
 */
export function ThemeMonths({ months, covered, rows }: { months: string[]; covered: number[]; rows: ThemeMonthRow[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.counts.map((n) => n ?? 0)));
  const W = 240;
  const H = 36;
  const gap = 2;
  const bw = (W - gap * (months.length - 1)) / months.length;
  const last = months.length - 1;
  const note = (i: number) =>
    !covered[i] ? " : données indisponibles" : covered[i] < daysIn(months[i]) && i !== last ? ` (${covered[i]} jours couverts sur ${daysIn(months[i])})` : i === last ? " (mois en cours)" : "";
  return (
    <div className="flex flex-col gap-1">
      <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
        {rows.map((r) => {
          const total = r.counts.reduce<number>((a, b) => a + (b ?? 0), 0);
          // Couverture comprise : « données indisponibles », jours couverts d'un mois partiel, mois en cours
          const summary = months
            .map((m, i) => `${monthLabel(m, { month: "long", year: "numeric" })}${r.counts[i] == null ? "" : ` : ${r.counts[i]}`}${note(i)}`)
            .join(", ");
          return (
            <li key={r.slug} className="flex items-center gap-3 py-2">
              <span className="flex w-28 shrink-0 items-center gap-1.5 text-sm text-fg sm:w-40">
                <CategoryIcon slug={r.slug} size={14} className="shrink-0 text-subtle" />
                <span className="truncate">{r.name}</span>
              </span>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${r.name}, news par mois : ${summary}`} className="h-9 min-w-0 flex-1" preserveAspectRatio="none">
                <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--color-line)" strokeWidth={1} />
                {r.counts.map((n, i) => {
                  const x = i * (bw + gap);
                  const label = `${r.name}, ${monthLabel(months[i], { month: "long", year: "numeric" })}${n == null ? "" : ` : ${n} news`}${note(i)}`;
                  const h = n ? Math.max(2, (n * (H - 2)) / max) : 0;
                  return (
                    <g key={months[i]}>
                      <rect x={x} y={0} width={bw} height={H} fill="transparent">
                        <title>{label}</title>
                      </rect>
                      {n == null ? (
                        <line x1={x + 1} x2={x + bw - 1} y1={H - 4} y2={H - 4} stroke="var(--color-subtle)" strokeWidth={1} strokeDasharray="2 2" pointerEvents="none" />
                      ) : (
                        h > 0 && <rect x={x} y={H - h} width={bw} height={h} rx={1.5} fill="var(--color-accent)" opacity={i === last ? 0.45 : 0.9} pointerEvents="none" />
                      )}
                    </g>
                  );
                })}
              </svg>
              <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted">{total.toLocaleString("fr-FR")}</span>
            </li>
          );
        })}
      </ul>
      <p className="m-0 flex justify-between gap-3 pl-[7.75rem] pr-[4.25rem] text-xs text-subtle sm:pl-[10.75rem]">
        <span>{monthLabel(months[0], { month: "short", year: "numeric" })}</span>
        <span>{monthLabel(months[last], { month: "short", year: "numeric" })}</span>
      </p>
    </div>
  );
}
