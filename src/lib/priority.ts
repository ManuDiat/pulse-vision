/**
 * Ordre des news (validé par Emmanuel le 2026-11-28, avec Codex) : une news passe devant si elle est très
 * importante pour le monde de l'IA OU très importante pour lui.
 *   priorité = fraîcheur × (0,9 × max(Monde, Toi) + 0,1 × min(Monde, Toi))
 * Monde : portée et conséquence données par l'IA (0 à 2 chacune), avec un plancher par la reprise
 * (5 rédactions indépendantes ou plus). Toi : la pertinence, plus les sujets suivis et les avis.
 * La popularité seule ne fait pas monter une news : elle ne sert qu'à départager.
 * Fonctions pures, partagées par le Fil, le Briefing et la carte en ronds.
 */

/** Reprise à partir de laquelle une news compte d'office pour le monde (même seuil que magnitudeOf) */
const WIDELY_COVERED = 5;
/** Une source unique peu fiable (1 ou 2 sur 5) ne fait pas une news importante tant que rien ne confirme */
const LOW_RELIABILITY = 2;
const UNCONFIRMED_MAX = 50;
/** Sujet suivi : bonus sur la note Toi */
const FOLLOWED_BONUS = 15;
/** Une news pas encore notée reçoit une note Toi neutre, pour ne pas disparaître la première heure */
const UNSCORED_ME = 50;
/** Nouveautés « qui ont du poids » : score sans fraîcheur au moins égal à ce seuil */
export const WEIGHT_MIN = 40;

export type PriorityInput = {
  scope: number | null | undefined;
  consequence: number | null | undefined;
  editors: number;
  pressReliability?: number | null;
  relevance: number | null;
  verdict?: number | null;
  followed?: boolean;
  first_at: string;
};

/** Monde (0-100) : ce que la news change pour le monde de l'IA */
export function worldScore(c: Pick<PriorityInput, "scope" | "consequence" | "editors" | "pressReliability">): number {
  const ai = 25 * ((c.scope ?? 0) + (c.consequence ?? 0));
  const floor = c.editors >= WIDELY_COVERED ? Math.min(100, 10 * (c.editors + 1)) : 0;
  const w = Math.max(ai, floor);
  const unconfirmed = c.editors <= 1 && c.pressReliability != null && c.pressReliability <= LOW_RELIABILITY;
  return unconfirmed ? Math.min(w, UNCONFIRMED_MAX) : w;
}

/** Toi (0-100) : ce que la news vaut pour Emmanuel */
export function meScore(c: Pick<PriorityInput, "relevance" | "verdict" | "followed">): number {
  if (c.verdict === 1) return 100;
  return Math.min(100, (c.relevance ?? UNSCORED_ME) + (c.followed ? FOLLOWED_BONUS : 0));
}

/**
 * Fraîcheur : 1 à l'apparition, jamais sous 0,5. La demi-vie suit la période regardée (la moitié, et au moins 12 h),
 * pour qu'une grosse news de lundi ne passe pas derrière une news moyenne d'hier sur 7 jours.
 */
export const halfLifeFor = (periodHours: number) => Math.max(12, periodHours / 2);
export function freshness(firstAt: string, halfLifeHours = 12, now = Date.now()): number {
  const age = Math.max(0, (now - new Date(firstAt).getTime()) / 3600_000);
  return 0.5 + 0.5 * 2 ** (-age / halfLifeHours);
}

/** Poids de la news sans la fraîcheur : le plus fort des deux axes décide presque tout */
export function weightOf(c: PriorityInput): number {
  const w = worldScore(c);
  const m = meScore(c);
  return 0.9 * Math.max(w, m) + 0.1 * Math.min(w, m);
}

export function priorityOf(c: PriorityInput, halfLifeHours = 12, now = Date.now()): number {
  return freshness(c.first_at, halfLifeHours, now) * weightOf(c);
}
