// Écritures des textes (sans dépendance : utilisable côté client comme côté serveur).

/** Écritures non latines (cyrillique, hébreu, arabe, thaï, kana, idéogrammes, hangûl) */
export const NON_LATIN = /[\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF66-\uFF9F]/;

/** Écrit surtout dans une écriture non latine (au moins 30 % des lettres) : un nom chinois cité dans un texte anglais ne compte pas */
export const mostlyNonLatin = (text: string) => {
  // Lettres seulement, des deux côtés du rapport : les chiffres d'une écriture non latine ne comptent pas
  const letters = text.match(/\p{L}/gu) ?? [];
  // Toute lettre hors de l'alphabet latin compte (devanagari, thaï, kana…), pas seulement les plages de NON_LATIN
  return letters.length > 0 && letters.filter((l) => !/\p{Script=Latin}/u.test(l)).length / letters.length >= 0.3;
};


/** Langue probable d'un texte écrit surtout dans une écriture non latine (null sinon) : sert quand ni la notation ni la source ne la donnent */
export function scriptLang(text: string): string | null {
  if (!mostlyNonLatin(text)) return null;
  if (/[぀-ヿｦ-ﾟ]/.test(text)) return "ja";
  if (/[가-힯]/.test(text)) return "ko";
  if (/[㐀-鿿豈-﫿]/.test(text)) return "zh";
  if (/[Ѐ-ӿ]/.test(text)) return "ru";
  if (/[؀-ۿ]/.test(text)) return "ar";
  if (/[֐-׿]/.test(text)) return "he";
  if (/[฀-๿]/.test(text)) return "th";
  if (/[Ͱ-Ͽ]/.test(text)) return "el";
  return null;
}

/** Deux drapeaux emoji collés (paires d'indicateurs régionaux) : une espace entre eux, pour qu'ils se lisent (demande d'Emmanuel) */
export const spaceFlags = <T extends string | null>(t: T): T => (t ? (t.replace(/(\p{RI}{2})(?=\p{RI}{2})/gu, "$1 ") as T) : t);
