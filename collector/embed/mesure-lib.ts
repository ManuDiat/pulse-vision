// Fonctions pures de la mesure des empreintes françaises (vague 3) : textes et statistiques, sans base ni modèle,
// pour être testées par npm test (collector/lib/empreintes-fr.test.ts).

/** Texte d'origine : même forme que _embedding_text en mode 'src' (migrations 0045 et 0065) */
export function sourceText(c: { title: string; title_full?: string | null }, excerpt: string | null | undefined): string {
  const head = c.title_full && c.title_full !== "" ? c.title_full : c.title;
  const ex = excerpt ? excerpt.slice(0, 400) : "";
  return (head + (ex ? ` — ${ex}` : "")).slice(0, 600);
}

/** Texte français : même forme que _embedding_text en mode 'fr' (migration 0065) ; null si la news n'est pas notée */
export function frenchText(c: { title_fr?: string | null; summary_fr?: string | null }): string | null {
  const t = c.title_fr?.trim();
  if (!t) return null;
  const s = c.summary_fr ? c.summary_fr.slice(0, 400) : "";
  return (t + (s ? ` — ${s}` : "")).slice(0, 600);
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Aire sous la courbe ROC : probabilité qu'une vraie paire soit mieux notée qu'une fausse (0,5 = au hasard) */
export function auc(pos: number[], neg: number[]): number | null {
  if (!pos.length || !neg.length) return null;
  const n = [...neg].sort((x, y) => x - y);
  let win = 0;
  for (const p of pos) {
    // Nombre de négatives strictement sous p, et ex aequo (recherche dichotomique)
    let lo = 0, hi = n.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (n[m] < p) lo = m + 1; else hi = m; }
    let eq = lo;
    while (eq < n.length && n[eq] === p) eq++;
    win += lo + (eq - lo) / 2;
  }
  return win / (pos.length * neg.length);
}

/** Seuil qui ne laisse passer qu'une part `fpr` des fausses paires, et la part des vraies paires trouvées à ce seuil */
export function recallAtFpr(pos: number[], neg: number[], fpr: number): { threshold: number; recall: number } | null {
  if (!pos.length || !neg.length) return null;
  const n = [...neg].sort((x, y) => y - x);
  const k = Math.min(n.length - 1, Math.floor(n.length * fpr));
  const threshold = n[k];
  return { threshold, recall: pos.filter((p) => p > threshold).length / pos.length };
}

/** Part des valeurs >= t */
export const shareAbove = (v: number[], t: number) => (v.length ? v.filter((x) => x >= t).length / v.length : 0);

/**
 * Seuil équivalent sans étiquette : le seuil de la nouvelle distribution qui laisse passer la MÊME part de paires
 * que `t` dans l'ancienne (même volume de propositions pour le regroupement, les liens, les événements).
 */
export function equivalentThreshold(before: number[], after: number[], t: number): number | null {
  if (!before.length || !after.length) return null;
  const share = shareAbove(before, t);
  const a = [...after].sort((x, y) => y - x);
  if (share <= 0) return a[0];
  const k = Math.min(a.length - 1, Math.max(0, Math.ceil(share * a.length) - 1));
  return a[k];
}

/** Rang de `j` parmi les voisines de `i` (1 = la plus proche), sur toutes les empreintes du corpus */
export function rankOf(vecs: ArrayLike<number>[], i: number, j: number): number {
  const s = dot(vecs[i], vecs[j]);
  let r = 1;
  for (let k = 0; k < vecs.length; k++) if (k !== i && k !== j && dot(vecs[i], vecs[k]) > s) r++;
  return r;
}

export const median = (v: number[]) => {
  if (!v.length) return NaN;
  const s = [...v].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

export const fmt = (x: number | null | undefined, d = 3) => (x == null || Number.isNaN(x) ? "—" : x.toFixed(d));
