/**
 * Signal « Ça monte » (sans IA, migration 0064) : news reprises par de plus en plus de médias distincts ces 3 dernières
 * heures (au moins 4 nouveaux médias, rythme au moins double de la fenêtre précédente, news vue depuis 6 h au moins).
 */
export type Rising = {
  cluster_id: number;
  event_id: number | null;
  new_media: number;
  prev_media: number;
  total_media: number;
  new_x: number;
  age_h: number;
};

export const RISING_WINDOW_H = 3;

/** Info-bulle : « +5 médias en 3 h (2 dans les 3 h d'avant) · 4 posts X » */
export function risingLabel(r: Rising): string {
  const media = `+${r.new_media} médias en ${RISING_WINDOW_H} h`;
  const before = r.prev_media > 0 ? ` (${r.prev_media} dans les ${RISING_WINDOW_H} h d'avant)` : ` (aucun dans les ${RISING_WINDOW_H} h d'avant)`;
  const x = r.new_x > 0 ? ` · ${r.new_x === 1 ? "1 post X" : `${r.new_x} posts X`}` : "";
  return `${media}${before}${x}`;
}
