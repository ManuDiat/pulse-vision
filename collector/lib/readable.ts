// Fichiers lus par les sous-agents (outil Read) : depuis le 04/12, Read coupe une ligne trop longue, même avec
// allow_large. Un JSON compact tient sur une seule ligne : au tri de 14:59 UTC, les sous-agents n'ont vu que le début
// de leurs parts. On écrit donc ces fichiers indentés (une valeur par ligne), et un texte plus long que TEXT_PIECE
// est coupé en une liste de morceaux à lire à la suite (aucune ligne ne dépasse ~1 600 caractères).
export const TEXT_PIECE = 1500;

/** Coupe un texte en morceaux d'au plus max caractères, de préférence sur une espace */
export function pieces(s: string, max = TEXT_PIECE): string[] {
  const out: string[] = [];
  let rest = s;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.6) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) out.push(rest);
  return out;
}

function shorten(x: unknown): unknown {
  if (typeof x === "string") return x.length > TEXT_PIECE ? pieces(x) : x;
  if (Array.isArray(x)) return x.map(shorten);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, shorten(v)]));
  return x;
}

/** JSON lisible en entier par l'outil Read : indenté, textes longs en morceaux */
export const readable = (x: unknown) => JSON.stringify(shorten(x), null, 1) + "\n";

/** Plus longue ligne d'un texte (contrôle) */
export const longestLine = (s: string) => s.split("\n").reduce((m, l) => Math.max(m, l.length), 0);
