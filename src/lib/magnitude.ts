/**
 * Ampleur d'une news : compte-t-elle pour le monde de l'IA ? Indépendante de la pertinence pour Emmanuel.
 * L'IA donne la portée et la conséquence (0 à 2 chacune, docs/tache-notation.md étape 7) ;
 * la confirmation par des rédactions indépendantes s'y ajoute ici, à la lecture.
 */
export type Magnitude = "majeure" | "notable" | "mineure";

export const MAGNITUDE_LABEL: Record<Magnitude, string> = { majeure: "Majeure", notable: "Notable", mineure: "Mineure" };

/** Rédactions indépendantes au-delà desquelles une news est très reprise */
const WIDELY_COVERED = 5;

export function magnitudeOf(scope: number | null | undefined, consequence: number | null | undefined, editors: number): Magnitude {
  // Pas encore évaluée par l'IA (moins d'une heure) : seule la reprise compte, et elle ne suffit pas
  // à faire une majeure, sauf reprise massive (sinon une news monterait puis redescendrait une heure après)
  if (scope == null || consequence == null) return editors >= 2 * WIDELY_COVERED ? "majeure" : editors >= 3 ? "notable" : "mineure";
  const corroboration = editors >= WIDELY_COVERED ? 2 : editors >= 2 ? 1 : 0;
  const total = scope + consequence + corroboration;
  // Majeure : un fait qui change vraiment quelque chose, ou repris partout
  if (total >= 4 && (consequence === 2 || editors >= WIDELY_COVERED)) return "majeure";
  if (total >= 2) return "notable";
  return "mineure";
}

/** Rang pour trier à ampleur égale : la plus lourde d'abord */
export const magnitudeWeight = (scope: number | null | undefined, consequence: number | null | undefined, editors: number) =>
  (scope ?? 0) + (consequence ?? 0) + Math.min(editors, 10) / 4;
