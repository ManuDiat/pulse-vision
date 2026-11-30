// Notation par événement, étape 1 : fonctions pures (sans base) de comparaison des classements.
// Le rattachement (décision par paire, contrôle des groupes, gel) se fait en base : events_run, migration 0060.

/** Recouvrement de deux classements (ids), sur les n premiers : numérateur et dénominateur */
export function topOverlap(before: (number | string)[], after: (number | string)[], n: number) {
  const a = new Set(before.slice(0, n));
  const b = new Set(after.slice(0, n));
  let num = 0;
  for (const x of a) if (b.has(x)) num++;
  return { num, den: Math.min(n, a.size) };
}

/** Ramène un classement de news à un classement d'événements : chaque événement à sa première occurrence */
export function collapseToEvents(clusterIds: number[], eventOf: (id: number) => number | null | undefined): (number | string)[] {
  const out: (number | string)[] = [];
  const seen = new Set<number | string>();
  for (const c of clusterIds) {
    const e = eventOf(c);
    const key = e ?? `news${c}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}
