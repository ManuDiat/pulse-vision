/** Texte ramené à `max` caractères au plus : coupé à la dernière phrase entière, sinon au dernier mot, avec « … ». */
export function shorten(text: string, max: number): string {
  // Demi-caractère isolé ou caractère nul écrit par l'IA : la base refuserait tout l'envoi
  const t = text.replace(/[\u{D800}-\u{DFFF}\0]/gu, "").trim();
  if (t.length <= max) return t;
  const ends = [...t.slice(0, max + 1).matchAll(/[.!?…](?=\s)/g)].map((m) => m.index + 1);
  const end = ends.at(-1) ?? 0;
  if (end >= max / 2) return t.slice(0, end);
  // Jamais au milieu d'un caractère double (emoji) : la base refuse un demi-caractère
  const cut = t.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "");
  const space = cut.lastIndexOf(" ");
  return `${(space >= max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`;
}
