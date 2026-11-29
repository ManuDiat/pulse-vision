/**
 * Titres et textes d'articles en langue étrangère dans les vues (choix d'Emmanuel) : on ne montre jamais
 * le texte d'origine. À la place, le titre anglais traduit de la news (clusters.title_en), avec le drapeau ;
 * sans traduction encore, l'élément est masqué jusqu'à la prochaine notation.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { chunks } from "@/lib/tiers";

/** Écritures non latines (cyrillique, hébreu, arabe, thaï, kana, idéogrammes, hangûl) */
export const NON_LATIN = /[\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF66-\uFF9F]/;

/** Texte étranger dont la news n'est pas encore traduite (rare : les vues ne lisent que des news notées) */
export const PENDING = "Texte en langue étrangère, traduit au prochain tri";

/** Langue étrangère portée par l'une des sources d'un article (toutes ses mentions sont regardées) */
export const langOfMentions = (ms: { sources: { lang?: string | null } | null }[] | null | undefined) => (ms ?? []).find((m) => m.sources?.lang)?.sources?.lang ?? null;

export type English = { lang: string | null; title_en: string | null };

/** Écrit surtout dans une écriture non latine (au moins 30 % des lettres) : un nom chinois cité dans un texte anglais ne compte pas */
export const mostlyNonLatin = (text: string) => {
  // Lettres seulement, des deux côtés du rapport : les chiffres d'une écriture non latine ne comptent pas
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length > 0 && letters.filter((l) => NON_LATIN.test(l)).length / letters.length >= 0.3;
};

/** Texte venu d'une source étrangère (sources.lang renseignée) ou écrit surtout dans une écriture non latine */
export const isForeign = (text: string | null | undefined, srcLang?: string | null) => Boolean(srcLang) || (!!text && mostlyNonLatin(text));

/**
 * Ce qu'une vue peut afficher à la place d'un titre d'article : le titre tel quel s'il n'est pas étranger,
 * sinon le titre anglais de sa news avec la langue d'origine (pour le drapeau), sinon null (à masquer).
 */
export function shownTitle(text: string | null | undefined, srcLang: string | null | undefined, en: English | null | undefined): { text: string; lang: string | null } | null {
  if (!text) return null;
  if (!isForeign(text, srcLang)) return { text, lang: null };
  if (en?.title_en) return { text: en.title_en, lang: srcLang ?? en.lang ?? "xx" };
  return null;
}

/** Langue et titre anglais des news citées, lus par paquets */
export async function loadEnglish(supabase: SupabaseClient, ids: Iterable<number | null | undefined>): Promise<Map<number, English>> {
  const want = [...new Set([...ids].filter((x): x is number => typeof x === "number"))];
  const out = new Map<number, English>();
  for (const part of chunks(want, 200)) {
    const { data } = await supabase.from("clusters").select("id, lang, title_en").in("id", part);
    for (const c of (data ?? []) as ({ id: number } & English)[]) out.set(c.id, { lang: c.lang, title_en: c.title_en });
  }
  return out;
}

/** Même chose depuis des articles (un post X, un article) : le titre anglais de la news de chacun */
export async function loadEnglishOfArticles(supabase: SupabaseClient, articleIds: Iterable<number | null | undefined>): Promise<Map<number, English>> {
  const want = [...new Set([...articleIds].filter((x): x is number => typeof x === "number"))];
  const clusterOf = new Map<number, number>();
  for (const part of chunks(want, 200)) {
    const { data } = await supabase.from("articles").select("id, cluster_id").in("id", part);
    for (const a of (data ?? []) as { id: number; cluster_id: number | null }[]) if (a.cluster_id != null) clusterOf.set(a.id, a.cluster_id);
  }
  const english = await loadEnglish(supabase, clusterOf.values());
  return new Map([...clusterOf].flatMap(([a, c]) => (english.has(c) ? [[a, english.get(c)!] as const] : [])));
}
