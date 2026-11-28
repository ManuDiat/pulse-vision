/** Analyse de mots partagée par les vues de recherche : sans accents ni casse, mot entier ou variante de nombre explicite */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
export const wordsOf = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Petits mots ignorés dans une recherche */
export const STOPWORDS = new Set("le la les un une des de du d l et en au aux sur pour par avec dans ce cette ces qui que quoi est sont a ont".split(" "));
export const termsOf = (q: string) => wordsOf(q).filter((w) => w.length > 1 && !STOPWORDS.has(w));
/** Formes acceptées pour un mot cherché : lui-même, singulier ou pluriel (s, x, al/aux, eau/eaux) */
export function variants(w: string): Set<string> {
  const out = new Set([w]);
  if (w.endsWith("aux") && w.length > 4) out.add(`${w.slice(0, -3)}al`);
  if (w.endsWith("al")) out.add(`${w.slice(0, -2)}aux`);
  if (/[sx]$/.test(w) && w.length > 3) out.add(w.slice(0, -1));
  else {
    out.add(`${w}s`);
    if (/(eau|eu|au)$/.test(w)) out.add(`${w}x`);
  }
  return out;
}
export const sameWord = (x: string, w: string) => variants(w).has(x);
export const matchAll = (ws: string[], terms: string[]) => terms.every((w) => ws.some((x) => sameWord(x, w)));
