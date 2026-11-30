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

