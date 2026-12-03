type Res = Record<string, unknown>;

/**
 * Écarts entre Haiku et Sonnet sur une news reprise (accord d'Emmanuel du 03/12 : mesurer avant de réduire les reprises).
 * Rangés par motif de reprise (fit 2, fit 3, promo, spam) : une reprise « inchangée » n'a modifié ni la note fit,
 * ni value, ni le masquage, ni la catégorie. Enregistré dans scoring_runs.steps.reprises.stats.
 */
export function reviewStats(pairs: { h: Res; s: Res }[]): Record<string, number> {
  const st: Record<string, number> = {};
  const add = (k: string) => (st[k] = (st[k] ?? 0) + 1);
  for (const { h, s } of pairs) {
    const why = h.hide === "promo" || h.hide === "spam" ? String(h.hide) : `fit${h.fit}`;
    const pick = (k: string) => (k in s ? s[k] : h[k]) ?? null;
    const hf = Number(h.fit), sf = Number(pick("fit"));
    const fit = sf !== hf, value = pick("value") !== (h.value ?? null), hide = pick("hide") !== (h.hide ?? null), cat = pick("category") !== (h.category ?? null);
    add(`${why}_n`);
    if (!fit && !value && !hide && !cat) add(`${why}_inchange`);
    if (sf > hf) add(`${why}_fit_monte`);
    if (sf < hf) add(`${why}_fit_baisse`);
    if (Math.abs(sf - hf) >= 2) add(`${why}_fit_ecart2`);
    if (hf >= 2 && sf < 2) add(`${why}_sort_des_importantes`);
    if (value) add(`${why}_value_change`);
    if (hide) add(`${why}_masquage_change`);
    if (cat) add(`${why}_categorie_change`);
  }
  return st;
}
