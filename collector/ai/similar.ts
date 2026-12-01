// Rapprochement de news par leurs mots (fonctions pures, sans base, testables).
// Deux voies pour proposer une news à l'IA comme « peut-être le même événement » :
//  - les titres partagent une bonne part de leurs mots (règle d'origine) ;
//  - les textes (titre, résumé ou extrait) partagent un mot rare, comme un nom propre (« Siren »),
//    et assez de poids au total. Un mot présent dans beaucoup de news (« IA », « Anthropic ») compte peu.
import { normalizeTitle, titleTokens } from "../lib/text";

/** Part des mots du titre le plus court qu'il faut retrouver dans l'autre, et au moins 2 mots communs. */
export const MIN_TITLE_OVERLAP = 0.34;
const MIN_TITLE_SHARED = 2;
/** Voie « texte » : au moins 3 mots communs, dont un rare (présent dans 5 news au plus), pour un poids total suffisant. */
const MIN_TEXT_SHARED = 3;
const RARE_DF = 5;
export const MIN_TEXT_WEIGHT = 14;
/**
 * Voie « gros sujet » (passe de rattrapage seulement) : beaucoup de poids en commun, même sans mot rare.
 * Constat du 1er/12 : sur un gros sujet, les noms propres (« Amodei », « Siri ») reviennent dans des dizaines
 * de news et ne comptent plus comme rares, si bien que deux récits du même fait n'étaient jamais proposés
 * (essai d'Amodei, suite bureautique d'Amazon, accord d'Apple avec la presse, fusion Chat/Work de ChatGPT).
 * Mesuré sur 72 h (2 365 news) : 25 retrouve les 4 paires pour environ 5 % de candidates en plus ; l'IA tranche toujours.
 */
export const STRONG_TEXT_WEIGHT = 25;

// Racine grossière : « contre-attaque » et « contre-attaquent » se rejoignent
const stem = (w: string) => (w.length > 6 ? w.slice(0, 6) : w);
// Posts X : le texte commence par « @compte : » ; le nom du compte ne dit rien de l'événement
const clean = (t: string | null | undefined) => normalizeTitle((t ?? "").replace(/^@\w+\s*:\s*/, ""));

/** Mots d'un titre (sans racine), pour la règle d'origine. */
export const titleWords = (t: string | null | undefined) => titleTokens(clean(t));

/** Mots (racines) de plusieurs textes réunis. Les nombres seuls (« 2025 », « 10 ») ne disent rien de l'événement. */
export function textWords(...texts: (string | null | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const w of titleTokens(clean(t))) if (!/^[\d.,+-]+$/.test(w)) out.add(stem(w));
  return out;
}

export function titleOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared < MIN_TITLE_SHARED ? 0 : shared / Math.min(a.size, b.size);
}

/** Fréquence de chaque mot dans le corpus, pour pondérer : un mot rare pèse lourd. */
export function makeIdf(corpus: Iterable<Set<string>>) {
  const df = new Map<string, number>();
  let n = 0;
  for (const s of corpus) {
    n++;
    for (const w of s) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const N = n + 1;
  return {
    df: (w: string) => df.get(w) ?? 0,
    idf: (w: string) => Math.log(N / (1 + (df.get(w) ?? 0))),
  };
}

/** Poids des mots communs, et si la voie « texte » s'applique (un mot rare, assez de mots et de poids). */
export function textMatch(a: Set<string>, b: Set<string>, idf: ReturnType<typeof makeIdf>): { weight: number; ok: boolean; strong: boolean } {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let n = 0;
  let weight = 0;
  let rare = false;
  for (const w of small) {
    if (!big.has(w)) continue;
    n++;
    weight += idf.idf(w);
    if (w.length >= 4 && idf.df(w) <= RARE_DF) rare = true;
  }
  return { weight, ok: n >= MIN_TEXT_SHARED && rare && weight >= MIN_TEXT_WEIGHT, strong: n >= MIN_TEXT_SHARED && weight >= STRONG_TEXT_WEIGHT };
}

/** `titles` : le titre d'origine et, s'il existe, le titre français (comparés chacun de leur côté). */
export type Doc = { id: number; titles: Set<string>[]; text: Set<string> };

/**
 * Les news de `pool` proches de `doc` (titre proche, ou texte qui partage un mot rare),
 * les plus proches d'abord. Au plus `max`.
 * `strong` : accepte aussi la voie « gros sujet » (passe de rattrapage, sur les titres et résumés français).
 * La notation ne l'utilise pas : chaque candidate de plus y passe par le modèle le plus cher.
 */
export function nearest(doc: Doc, pool: Doc[], idf: ReturnType<typeof makeIdf>, max: number, accept: (d: Doc) => boolean = () => true, strong = false) {
  const found: { d: Doc; key: number }[] = [];
  for (const d of pool) {
    if (d.id === doc.id || !accept(d)) continue;
    let t = 0;
    for (const a of doc.titles) for (const b of d.titles) t = Math.max(t, titleOverlap(a, b));
    const m = textMatch(doc.text, d.text, idf);
    // Classement au poids des mots communs : des mots rares partagés comptent plus qu'un titre
    // qui ne partage que des mots courants (« Anthropic », « IA », « sécurité »)
    if (t >= MIN_TITLE_OVERLAP || m.ok || (strong && m.strong)) found.push({ d, key: m.weight });
  }
  return found.sort((x, y) => y.key - x.key).slice(0, max).map((f) => f.d);
}
