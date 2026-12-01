/**
 * Vues associées aux sujets suivis (demande d'Emmanuel du 29/11) :
 * - le bloc « Vues utiles » de la page d'un sujet (/fil?sujet=) ouvre ces vues déjà filtrées sur le sujet ;
 * - le filtre « Sujet suivi » de la page Vues (paramètre suivi=) restreint les news de la période au sujet.
 * Le filtre agit sur les news de la période (loadViewData) : les vues qui lisent autre chose
 * (historique, lectures, comptes du mois, contrôle de l'algo) ne se filtrent pas et le disent.
 */

/** Période par défaut des liens du bloc : un sujet a trop peu de news en 24 h pour certaines vues */
export const TOPIC_PERIOD = "7j";

export type TopicViewGroup = "histoire" | "vite" | "qui" | "x" | "temps";
export const TOPIC_GROUPS: Record<TopicViewGroup, string> = {
  histoire: "Comprendre l'histoire",
  vite: "Rattraper vite",
  qui: "Qui en parle",
  x: "Presse et X",
  temps: "Le temps",
};

/** `slug` : vue de /vues, ou "frise" pour la page /frise du sujet. `blurb` : {s} = nom du sujet. */
export type TopicView = { slug: string; name: string; blurb: string; group: TopicViewGroup; icon: string };

/** Les 8 premières sont affichées, les suivantes derrière « Voir les autres » */
export const TOPIC_VIEWS: TopicView[] = [
  { slug: "metro", name: "Métro des affaires", blurb: "Comment chaque affaire {s} avance, station par station", group: "histoire", icon: "metro" },
  { slug: "calendrier", name: "Calendrier thermique", blurb: "Quels jours ont été chargés sur {s}", group: "histoire", icon: "calendar" },
  { slug: "frise", name: "Frise du sujet", blurb: "Les dates clés que tu as notées sur {s}", group: "histoire", icon: "frise" },
  { slug: "telegramme", name: "Télégramme", blurb: "Une ligne par news, pour rattraper vite", group: "vite", icon: "lines" },
  { slug: "graphe-acteurs", name: "Graphe des acteurs", blurb: "Qui gravite autour de {s}", group: "qui", icon: "graph" },
  { slug: "arbre-reprises", name: "Arbre des reprises", blurb: "Qui a sorti l'info en premier, quelles vagues ont suivi", group: "qui", icon: "tree" },
  { slug: "cote-a-cote", name: "Presse et X côte à côte", blurb: "Qui a dit quoi, et quand, des deux côtés", group: "x", icon: "split" },
  { slug: "accelerations", name: "Accélérations", blurb: "Quelle affaire {s} prend ou perd de la vitesse", group: "temps", icon: "trend" },
  { slug: "premiers", name: "Premiers sur l'info", blurb: "Quelles rédactions sortent en premier les news {s}", group: "qui", icon: "flag" },
  { slug: "tweet-news", name: "Du tweet à la news", blurb: "Qui parle en premier de {s}, X ou la presse", group: "x", icon: "arrow" },
  { slug: "loupe-semaine", name: "Semaine rejouable", blurb: "Quand chaque affaire {s} a démarré et laquelle a enflé le plus vite", group: "temps", icon: "play" },
  { slug: "en-chiffres", name: "La période en chiffres", blurb: "Que retenir de {s} en quelques chiffres", group: "vite", icon: "number" },
];
export const TOPIC_VIEWS_SHOWN = 8;

/**
 * Vues qui ne lisent pas les news de la période : le filtre « Sujet suivi » ne s'y applique pas.
 * Liste tirée du code des vues (celles qui n'utilisent pas `rows`), à compléter pour toute nouvelle vue de ce genre.
 */
export const NOT_TOPIC_FILTERABLE = new Set([
  "accord", "couvertures", "plancher", "persistants", "cohortes", "trous", "stabilite", "age-egal", "fil-x", "auteurs",
  "voix-officielles", "rattaches", "masques", "journal", "par-date", "hugging-face", "semaine-semaine", "mois", "erreurs-pronostic", "regrets",
  "mon-journal", "historique", "budget-defilement", "effet-recrutement", "argent-theme", "compteur-milliards", "investisseurs", "ligne-vie-produit",
  // Elles comparent tes sujets entre eux, ou en essaient un nouveau : un seul sujet les viderait de leur sens
  "feux", "source-sujet", "passerelles", "couverture", "essai-sujet",
  // Vues sur l'historique (29/11) : elles lisent toute la base, la courbe de 90 jours choisit son sujet elle-même
  "ampleur-recurrente", "il-y-a-un-mois", "mots-qui-montent", "sujets-jumeaux", "habitude",
  // Site vivant (01/12) : les éditions de La Une et les questions permanentes ont leurs propres lectures
  "la-une", "inconnues",
]);

/**
 * Vues de NOT_TOPIC_FILTERABLE qui lisent quand même `rows` (ou `dossiers`) : les news de la période leur sont chargées.
 * Pour toutes les autres vues de NOT_TOPIC_FILTERABLE, /vues ne lit pas ces news (elles font leurs propres lectures).
 * Vérifié composant par composant le 30/11 ; toute nouvelle vue de la liste qui se sert de `rows` doit être ajoutée ici.
 */
export const READS_ROWS_ANYWAY = new Set(["feux", "source-sujet", "passerelles", "couverture", "essai-sujet", "habitude"]);

/** La vue a besoin des news de la période (loadViewData) */
export const needsViewRows = (slug: string) => !NOT_TOPIC_FILTERABLE.has(slug) || READS_ROWS_ANYWAY.has(slug);

/**
 * Vues qui ne lisent pas la période choisie (elles ont leur propre fenêtre : 4 semaines, 90 jours, tout l'historique…) :
 * le menu Période n'y est pas montré (demande d'Emmanuel du 30/11, ex. « Jours de la semaine »).
 */
export const NO_PERIOD = new Set([
  "accord", "mon-journal", "par-date", "trous", "stabilite", "plancher", "persistants", "cohortes", "ampleur-recurrente", "il-y-a-un-mois",
  "courbe-90-jours", "mots-qui-montent", "sujets-jumeaux", "argent-theme", "compteur-milliards", "investisseurs", "jours-semaine", "couvertures",
  "semaine-semaine", "mois", "la-une", "inconnues",
]);
/** Vues qui ne lisent pas non plus le thème : le volet de filtres n'y est pas montré quand elles ne lisent pas non plus les sujets */
export const NO_THEME = new Set([
  "accord", "mon-journal", "par-date", "trous", "stabilite", "persistants", "cohortes", "ampleur-recurrente", "il-y-a-un-mois", "courbe-90-jours",
  "mots-qui-montent", "sujets-jumeaux", "couvertures", "semaine-semaine", "mois", "la-une", "inconnues",
]);
