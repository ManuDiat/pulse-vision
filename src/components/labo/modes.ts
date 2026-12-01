/**
 * Modes d'accueil du labo : chaque maquette aimée par Emmanuel (1/12/2026) devient un mode du même site,
 * interchangeable en un clic. Les modes « à venir » sont annoncés mais pas encore construits.
 */
export const SECTIONS = [
  { key: "ensemble", label: "Vue d'ensemble" },
  { key: "fil", label: "Fil" },
  { key: "sujets", label: "Sujets" },
  { key: "questions", label: "Questions" },
  { key: "archives", label: "Archives" },
  { key: "reglages", label: "Réglages" },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];
export const isSectionKey = (s: string): s is SectionKey => SECTIONS.some((x) => x.key === s);

export const MODES = [
  { key: "optique", name: "Table d'optique", origin: "V38", ready: true, line: "Trois plans de verre alignés : thèmes, événements, articles. Un faisceau traverse ce que tu choisis et déploie la news dans le plan de lecture." },
  { key: "strates", name: "Stratigraphe", origin: "V29", ready: true, line: "Une coupe du terrain : six thèmes en colonnes, le présent en surface, chaque jour une strate. Descends dans le temps à la molette." },
  { key: "constellation", name: "Constellation", origin: "V3 et V4", ready: false, line: "Les news en étoiles, reliées par leurs reprises." },
  { key: "ecluses", name: "Écluses", origin: "V32", ready: false, line: "Du signal au fait documenté, bassin par bassin." },
  { key: "meridien", name: "Méridien", origin: "V33", ready: false, line: "D'où vient un fait, où il est repris dans le monde." },
  { key: "echiquier", name: "Échiquier", origin: "V35", ready: false, line: "L'ampleur en rangées, ton intérêt en colonnes." },
  { key: "regie", name: "Régie", origin: "V30", ready: false, line: "La console des six pistes." },
  { key: "metier", name: "Métier", origin: "V36", ready: false, line: "La semaine tissée : sujets en trame, acteurs en chaîne." },
  { key: "chambre", name: "Chambre du temps", origin: "V37", ready: false, line: "Ce qui a changé depuis ta dernière lecture, en regard de ce que tu avais lu." },
] as const;
export type ModeKey = (typeof MODES)[number]["key"];
export const isModeKey = (s: string): s is ModeKey => MODES.some((m) => m.key === s && m.ready);
export const DEFAULT_MODE: ModeKey = "optique";
