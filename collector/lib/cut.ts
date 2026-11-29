/** Mots courts qui peuvent vraiment finir un titre (anglais, français, sigles) */
const SHORT_END = new Set(["ai", "ia", "us", "uk", "eu", "un", "it", "is", "be", "do", "go", "up", "on", "in", "of", "to", "at", "by", "me", "we", "tv", "vr", "ar", "x", "a", "i", "y", "ou", "où", "là", "le", "la", "et", "en", "il", "va", "pc", "5g", "4k"]);

/**
 * Titre probablement coupé par l'agrégateur (Google News tronque parfois en plein mot, sans le signaler) :
 * long, sans ponctuation finale, et qui finit sur un bout de mot d'une ou deux lettres.
 * Même règle que tidyCutTitle côté site (src/components/NewsCard.tsx).
 */
export function looksCut(t: string | null | undefined): boolean {
  const s = (t ?? "").trim();
  if (s.length < 90 || /[.!?…»"”')\]]$/.test(s)) return false;
  const m = s.match(/\s(\p{L}{1,2})$/u);
  return !!m && !SHORT_END.has(m[1].toLowerCase());
}
