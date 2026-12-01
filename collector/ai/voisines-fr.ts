// Voisines françaises « par rang » (migration 0068) : fonctions pures communes au rattachement des posts X
// (xlink-match.ts) et au regroupement des doublons (regroup-match.ts), testées par lib/voisines-fr.test.ts.
// La base renvoie, pour chaque élément, ses voisines les plus proches par l'empreinte du texte FRANÇAIS
// (similarité >= 0,88, 3 au plus, seulement entre deux empreintes françaises). Le script les ajoute APRÈS les
// candidates actuelles (mots, trigrammes, voisines par le sens au seuil), sans doublon, sans en évincer aucune.

/** Voisines françaises ajoutées au plus par élément ; FR_NEIGHBOURS=0 coupe l'ajout sans toucher la base */
export const MAX_FR = (() => {
  const n = Number(process.env.FR_NEIGHBOURS ?? 3);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 3) : 3;
})();

/** [id voisine, similarité], de la plus proche à la moins proche */
export type FrNeighbour = [id: number, similarity: number];

/**
 * Voisinage rendu symétrique (si A voit B, B voit A, avec la même similarité), puis trié par similarité
 * décroissante. Sert au regroupement, où une news récente peut proposer une news plus ancienne qui l'a vue.
 */
export function symmetricNeighbours(semFr: Record<string, FrNeighbour[]>): Map<number, FrNeighbour[]> {
  const best = new Map<number, Map<number, number>>();
  const put = (a: number, b: number, s: number) => {
    if (a === b || !Number.isFinite(s)) return;
    const m = best.get(a) ?? best.set(a, new Map()).get(a)!;
    if (!(m.get(b)! >= s)) m.set(b, s);
  };
  for (const [k, list] of Object.entries(semFr)) {
    const a = Number(k);
    for (const [b, s] of list ?? []) {
      put(a, b, s);
      put(b, a, s);
    }
  }
  const out = new Map<number, FrNeighbour[]>();
  for (const [a, m] of best) out.set(a, [...m].sort((x, y) => y[1] - x[1] || x[0] - y[0]));
  return out;
}

/**
 * Ajoute aux candidates `base` (gardées telles quelles, dans leur ordre) au plus `max` voisines françaises
 * admissibles (`ok`), absentes de `base`, de la plus proche à la moins proche.
 */
export function withFrenchNeighbours(base: number[], neighbours: FrNeighbour[] | undefined, ok: (id: number) => boolean, max = MAX_FR): number[] {
  const out = [...base];
  const seen = new Set(base);
  let added = 0;
  for (const [id] of [...(neighbours ?? [])].sort((x, y) => y[1] - x[1])) {
    if (added >= max) break;
    if (seen.has(id) || !ok(id)) continue;
    seen.add(id);
    out.push(id);
    added++;
  }
  return out;
}
