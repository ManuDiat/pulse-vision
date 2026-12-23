// Liens entre les news d'un dossier (docs/tache-notation.md, étape 8 bis). Un lien faux est retiré, seul :
// le 23/12, deux liens vers une annonce arrivée chez nous après ses réactions faisaient refuser toute l'analyse.

export const RELATIONS = ["reponse", "suite", "decision", "contredit", "precise"];
const KEYS = ["from", "to", "relation"];

/** Id pour le journal : jamais un texte écrit par l'IA (saut de ligne, objet) */
const show = (v: unknown) => (Number.isInteger(v) ? String(v) : "?");

/**
 * Garde les liens que la base accepte (_check_dossier_analysis) : d'une news du dossier vers une news antérieure,
 * un seul par news (le premier bon). order : les ids des news, de la plus ancienne à la plus récente.
 */
export function sortLinks(links: unknown[], order: number[]): { kept: unknown[]; dropped: string[] } {
  const pos = new Map<unknown, number>(order.map((id, i) => [id, i]));
  const froms = new Set<unknown>();
  const kept: unknown[] = [];
  const dropped: string[] = [];
  for (const l of links) {
    const o = (typeof l === "object" && l !== null && !Array.isArray(l) ? l : {}) as Record<string, unknown>;
    const name = `${show(o.from)} → ${show(o.to)}`;
    const a = pos.get(o.from);
    const b = pos.get(o.to);
    if (Object.keys(o).some((k) => !KEYS.includes(k)) || typeof o.relation !== "string" || !RELATIONS.includes(o.relation)) dropped.push(`${name} (mal formé)`);
    else if (a === undefined || b === undefined) dropped.push(`${name} (news absente du dossier)`);
    else if (b >= a) dropped.push(`${name} (pas vers une news antérieure)`);
    else if (froms.has(o.from)) dropped.push(`${name} (plusieurs liens pour cette news)`);
    else {
      froms.add(o.from);
      kept.push(l);
    }
  }
  return { kept, dropped };
}
