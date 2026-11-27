// Visites : une visite se termine après 30 min sans page vue. Une news est « nouvelle »
// si elle est entrée en base après la fin de la visite précédente.
export const VISIT_LAST = "pv_last";
export const VISIT_PREV = "pv_prev";
const GAP_MS = 30 * 60_000;

const num = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Fin de la visite précédente (ms), ou null pour une toute première visite. */
export function previousVisit(now: number, last: string | undefined, prev: string | undefined): number | null {
  const l = num(last);
  if (l === null) return null;
  return now - l > GAP_MS ? l : num(prev);
}
