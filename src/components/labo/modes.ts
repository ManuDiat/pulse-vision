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
  { key: "constellation", name: "Constellation", origin: "V3 et V4", ready: true, line: "Les news en étoiles, en nébuleuses par thème, reliées par leurs dossiers et tes sujets suivis. Zoom à la molette." },
  { key: "ecluses", name: "Écluses", origin: "V32", ready: true, line: "Du signal au fait documenté : chaque news monte de bassin quand des médias la reprennent." },
  { key: "meridien", name: "Méridien", origin: "V33", ready: true, line: "D'où vient un fait et où il est repris dans le monde, sur une carte au jour et à la nuit réels." },
  { key: "echiquier", name: "Échiquier", origin: "V35", ready: true, line: "L'ampleur pour l'IA en rangées, ton intérêt en colonnes : une pièce par news." },
  { key: "regie", name: "Régie", origin: "V30", ready: true, line: "La console des six pistes : un vu-mètre et le fait dominant par thème, une tête de lecture sur 7 jours." },
  { key: "metier", name: "Métier", origin: "V36", ready: true, line: "La semaine tissée : les thèmes en trame, tes sujets suivis en chaîne, une news à chaque croisement." },
  { key: "chambre", name: "Chambre du temps", origin: "V37", ready: true, line: "Ce qui a changé depuis ta dernière visite, thème par thème, en regard de ce qui était là avant." },
] as const;
export type ModeKey = (typeof MODES)[number]["key"];
export const isModeKey = (s: string): s is ModeKey => MODES.some((m) => m.key === s && m.ready);
export const DEFAULT_MODE: ModeKey = "optique";
