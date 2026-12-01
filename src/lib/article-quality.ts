/**
 * Corps d'un article lisible, ou rien (1er décembre) : Readability rend parfois les menus du site au lieu de
 * l'article (page payante, page de garde, consentement). On ne garde que la prose, et on écarte le texte
 * quand c'est surtout de la navigation ou un mur payant. Sert à la collecte (avant d'enregistrer le texte)
 * et au site (avant de l'afficher). Pas de contournement des murs payants : un article payant garde
 * son extrait et le lien vers la source.
 * Les écritures sans espaces entre les mots (chinois, japonais…) ne passent pas par ici : on ne sait pas y compter les mots.
 */

/** Un vrai paragraphe : une phrase d'au moins 6 mots qui se termine, ou au moins 12 mots */
function isProse(p: string): boolean {
  const words = p.split(/\s+/).filter(Boolean).length;
  return words >= 12 || (words >= 6 && /[.!?:;»"”')]\s*$/.test(p));
}

/** Marques d'un mur payant ou d'une page d'inscription */
const PAYWALL =
  /(subscribe|sign up|log ?in|sign in|register|create (a )?free account|become a member) (now |today )?to (read|continue|unlock|keep reading|access)|already (a |an )?(subscriber|member)\?|to continue reading|unlock (this|the full) (article|story)|this (article|story|content) is (only )?(available|reserved|exclusive) (to|for) (paid |premium )?(subscribers|members)|subscriber[- ]only|réservé aux abonnés|abonnez-vous pour (lire|continuer|accéder)|déjà abonné|pour lire la suite|article réservé|contenu réservé/i;

const MIN_PROSE_CHARS = 400;
/** Un enchaînement de lignes courtes plus long que ça, au milieu du texte, est un menu ou une liste de liens */
const MAX_SHORT_RUN = 3;

export type ArticleBody =
  | { ok: true; paragraphs: string[] }
  | { ok: false; reason: "navigation" | "payant" | "court" };

/** Paragraphes du corps de l'article, sans menus ni pieds de page ; ok=false si rien de lisible */
export function articleBody(text: string | null | undefined): ArticleBody {
  const paras = (text ?? "")
    .split(/\n\s*\n|\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(
      (p) =>
        p.length > 0 &&
        !/^(read more|lire la suite|lire aussi|à lire aussi|related|see also)\s*:?\s*(https?:\/\/\S+)?$/i.test(
          p,
        ),
    );
  const total = paras.reduce((n, p) => n + p.length, 0);
  const prose = paras.map(isProse);
  const proseChars = paras.reduce(
    (n, p, i) => n + (prose[i] ? p.length : 0),
    0,
  );
  if (!total || proseChars < MIN_PROSE_CHARS)
    return { ok: false, reason: PAYWALL.test(text ?? "") ? "payant" : "court" };
  // Surtout des lignes courtes : la page de garde, pas l'article
  if (proseChars / total < 0.4)
    return {
      ok: false,
      reason: PAYWALL.test(text ?? "") ? "payant" : "navigation",
    };
  // Mur payant : la mention est là et l'article qui reste est court (un chapeau)
  if (proseChars < 1500 && PAYWALL.test(text ?? ""))
    return { ok: false, reason: "payant" };

  // Début et fin : on retire tout ce qui précède le premier vrai paragraphe et suit le dernier
  const first = prose.indexOf(true);
  const last = prose.lastIndexOf(true);
  const out: string[] = [];
  for (let i = first; i <= last; ) {
    if (prose[i]) {
      out.push(paras[i++]);
      continue;
    }
    // Lignes courtes au milieu : un intertitre ou deux restent, une longue suite (menu, liens) part
    let j = i;
    while (j <= last && !prose[j]) j++;
    if (j - i < MAX_SHORT_RUN)
      out.push(...paras.slice(i, j).filter((p) => !PAYWALL.test(p)));
    i = j;
  }
  return { ok: true, paragraphs: out };
}
