/**
 * Langue de lecture du site (choix d'Emmanuel, 30/11) : un seul réglage global dans le menu.
 *  - « vo » (par défaut) : chaque news dans sa langue d'origine ; une news en langue étrangère
 *    (japonais, chinois…) en anglais traduit, jamais son texte d'origine (règle du 28/11).
 *  - « fr » : tout en français (titres et résumés traduits par la notation).
 * La bascule VO | FR de chaque carte reste, pour une exception ponctuelle.
 * Les vues qui calculent sur les mots (acteurs, montants…) continuent de lire title_fr : seul l'affichage change.
 */
import { mostlyNonLatin } from "@/lib/script";

export type ReadLang = "vo" | "fr";
export const READ_LANG_COOKIE = "pv_lang";
export const parseReadLang = (v: string | null | undefined): ReadLang => (v === "fr" ? "fr" : "vo");

/** Champs d'une news nécessaires pour choisir son titre affiché */
export type TitleFields = {
  title?: string | null;
  title_full?: string | null;
  title_fr?: string | null;
  title_en?: string | null;
  lang?: string | null;
};
/** Colonnes à ajouter au select d'une requête sur clusters (en plus de title_fr) pour pouvoir appeler shownNewsTitle */
export const TITLE_EXTRA = "title, title_full, title_en, lang";

const X_PREFIX = /^@\w+\s*:\s*/;
/** Un post X sert parfois de titre (news sans presse) : on retire « @compte : » et on coupe proprement */
function tidyTweet(t: string, max = 140): string {
  const s = t.replace(X_PREFIX, "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s;
}

/** Titre d'origine d'une news : complété s'il a été coupé par Google News, en anglais si la source est étrangère */
export function originalTitle(c: TitleFields): string | null {
  const raw = c.title?.trim() || null;
  if (c.lang || (raw && mostlyNonLatin(raw))) return c.title_en || c.title_fr || null;
  if (!raw) return c.title_fr ?? null;
  if (X_PREFIX.test(raw)) return tidyTweet(raw);
  const head = raw.replace(/\s+\S{1,2}$/, "").replace(/[….]+$/, "").slice(0, 60).toLowerCase();
  if (c.title_full && head.length >= 20 && c.title_full.toLowerCase().startsWith(head)) return c.title_full;
  return raw;
}

/** Titre à afficher selon la langue de lecture */
export function shownNewsTitle(c: TitleFields, mode: ReadLang): string | null {
  return mode === "fr" ? c.title_fr || originalTitle(c) : originalTitle(c) || c.title_fr || null;
}
