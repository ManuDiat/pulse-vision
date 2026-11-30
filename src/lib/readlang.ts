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
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  // Coupe au dernier espace s'il n'est pas trop loin, sinon à la limite (un très long mot ne vide pas le titre)
  const sp = s[max] === " " ? max : cut.lastIndexOf(" ");
  return `${sp >= max * 0.6 ? cut.slice(0, sp) : cut}…`;
}

/** Titre coupé par un agrégateur : finit par « … » ou « ... », ou s'arrête net après 80 caractères */
const looksCut = (t: string) => /(…|\.\.\.)\s*$/.test(t) || (t.length >= 80 && !/[.!?»"”')\]]$/.test(t));

/** Titre d'origine d'une news : complété s'il a été coupé par Google News, en anglais si la source est étrangère */
export function originalTitle(c: TitleFields): string | null {
  const translated = c.title_en || c.title_fr || null;
  if (c.lang) return translated;
  const raw = c.title?.trim() || c.title_full?.trim() || null;
  if (!raw) return c.title_fr ?? null;
  let pick = X_PREFIX.test(raw) ? tidyTweet(raw) : raw;
  // Titre complet retrouvé à la notation : seulement si le titre semble coupé et que le complet prolonge
  // tout le texte connu (sans le dernier fragment de mot, peut-être tronqué)
  const full = c.title_full?.trim();
  if (full && full !== raw && looksCut(raw)) {
    const known = raw.replace(/(…|\.\.\.)\s*$/, "").replace(/\s+\S{1,2}$/, "").trim().toLowerCase();
    if (known.length >= 20 && full.length > known.length && full.toLowerCase().startsWith(known)) pick = full;
  }
  // Le titre retenu est lui-même vérifié : jamais un texte surtout en écriture non latine
  return mostlyNonLatin(pick) ? translated : pick;
}

/** Titre à afficher selon la langue de lecture */
export function shownNewsTitle(c: TitleFields, mode: ReadLang): string | null {
  return mode === "fr" ? c.title_fr || originalTitle(c) : originalTitle(c) || c.title_fr || null;
}

/**
 * Résumé IA à afficher selon la langue de lecture : en VO, l'anglais (summary_en), sinon l'extrait de la
 * source quand on l'a, sinon le français ; en FR, le français d'abord.
 */
export function shownSummary(c: { summary_fr?: string | null; summary_en?: string | null }, mode: ReadLang, excerpt?: string | null): string | null {
  const fr = c.summary_fr?.trim() || null;
  const vo = c.summary_en?.trim() || excerpt?.trim() || null;
  return mode === "fr" ? fr || vo : vo || fr;
}
