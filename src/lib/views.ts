/**
 * Catalogue des vues : toutes celles qu'Emmanuel a voulu essayer (galeries du 28/11).
 * Chaque ouverture est comptée (table view_usage) pour supprimer plus tard celles qui ne servent pas.
 * `ready` : vue construite ; sinon elle est listée « à venir » avec ce qui lui manque.
 */
export type ViewDef = {
  slug: string;
  name: string;
  question: string;
  /** Galerie d'origine : 1 (première planche), 2 (Codex, deuxième planche), C (idée de Claude), 3 (troisième planche) */
  from: "1" | "2" | "3" | "C";
  ready: boolean;
  /** Donnée qui manque encore, pour les vues pas prêtes */
  needs?: string;
};

/** Familles de la page « Vues » (plan validé le 28/11) ; les outils de contrôle servent à régler le tri, pas à lire */
export const FAMILIES = [
  { key: "lire", name: "Lire et parcourir" },
  { key: "temps", name: "Le temps" },
  { key: "comparer", name: "Comparer" },
  { key: "trier", name: "Trier et filtrer" },
  { key: "liens", name: "Liens et acteurs" },
  { key: "controle", name: "Contrôle de l'algo" },
] as const;
export type Family = (typeof FAMILIES)[number]["key"];
const FAMILY_OF: Record<string, Family> = {
  matrice: "comparer", radar: "comparer", rang: "comparer", dispersion: "comparer", "poids-premier": "comparer", composition: "comparer", podium: "comparer", labos: "comparer", "face-a-face": "comparer", banc: "comparer",
  silence: "temps", durees: "temps", intervalles: "temps", anneaux: "temps", horloge: "temps", nuit: "temps", "demi-vie": "temps", heures: "temps", "loupe-semaine": "temps", metro: "temps", calendrier: "temps", riviere: "temps", sismographes: "temps", classement: "temps", depuis: "temps", accelerations: "temps", agenda: "temps",
  filtres: "trier", etages: "trier", quotas: "trier", seuil: "trier",
  archipel: "liens", ricochets: "liens", acteurs: "liens", terrains: "liens",
  diptyque: "controle", echos: "controle", bruit: "controle", entonnoir: "controle", "angles-morts": "controle", habitude: "controle",
};
export const familyOf = (slug: string): Family => FAMILY_OF[slug] ?? "lire";

export const VIEWS: ViewDef[] = [
  // Construites
  { slug: "carte", name: "La carte en ronds", question: "Quelles affaires dominent, et lesquelles sont faites de plein de petites news ?", from: "1", ready: true },
  { slug: "quartiers", name: "Quartiers", question: "Que se passe-t-il dans chaque thème ?", from: "1", ready: true },
  { slug: "loupe", name: "La loupe sur un dossier", question: "Que s'est-il passé dans cette affaire, et dans quel ordre ?", from: "1", ready: true },
  { slug: "matrice", name: "Matrice ampleur × pertinence", question: "Ce qui compte pour le monde, ce qui compte pour moi : où se croisent-ils ?", from: "1", ready: true },
  { slug: "mur", name: "Mur de une", question: "Si c'était un journal, que serait la une ?", from: "1", ready: true },
  { slug: "pupitre", name: "Le pupitre", question: "Quel tiroir mérite mon attention ?", from: "2", ready: true },
  { slug: "flash", name: "Flash 30 secondes", question: "Que retenir avant de partir ?", from: "2", ready: true },
  { slug: "bruit", name: "Bruit ou signal", question: "Ce qui buzze sur X est-il repris par la presse ?", from: "C", ready: true },
  { slug: "pile", name: "Pile de lecture", question: "Quoi lire en 10, 20 ou 60 minutes ?", from: "C", ready: true },
  // Galerie 3, famille « Le temps »
  { slug: "silence", name: "Jours de silence", question: "De quelle grande entreprise n'a-t-on plus parlé depuis longtemps ?", from: "3", ready: true },
  { slug: "durees", name: "Durées de vie", question: "Quelles affaires s'étendent dans la durée ?", from: "3", ready: true },
  { slug: "intervalles", name: "Intervalles dépliés", question: "Cette affaire revient-elle régulièrement ou par à-coups ?", from: "3", ready: true },
  { slug: "anneaux", name: "Anneaux de retour", question: "Ai-je surtout vu des débuts d'affaires ou des suites tardives ?", from: "3", ready: true },
  { slug: "horloge", name: "Horloge de 24 heures", question: "À quelle heure tombent les grosses news ?", from: "3", ready: true },
  { slug: "nuit", name: "Pendant ta nuit", question: "Que s'est-il passé pendant que je dormais ?", from: "3", ready: true },
  { slug: "demi-vie", name: "Demi-vie", question: "Quelle news est encore chaude, laquelle refroidit ?", from: "3", ready: true },
  { slug: "heures", name: "Quand l'actu tombe", question: "À quels moments de la journée faut-il ouvrir le site ?", from: "3", ready: true },
  // À venir
  { slug: "loupe-semaine", name: "Semaine rejouable", question: "Quand chaque affaire a-t-elle démarré, et laquelle a enflé le plus vite ?", from: "1", ready: true },
  { slug: "sujet", name: "Carte d'un sujet suivi", question: "Que se passe-t-il autour d'OpenAI (ou d'un autre sujet) ?", from: "1", ready: true },
  { slug: "archipel", name: "Archipel", question: "Quelles affaires sont liées entre elles ?", from: "1", ready: true },
  { slug: "metro", name: "Métro des affaires", question: "Comment chaque affaire avance-t-elle, station par station ?", from: "1", ready: true },
  { slug: "calendrier", name: "Calendrier thermique", question: "Quels jours ont été chargés, et sur quoi ?", from: "1", ready: true },
  { slug: "riviere", name: "Rivière des thèmes", question: "Quel thème a pris le dessus cette semaine ?", from: "1", ready: true },
  { slug: "mosaique", name: "Mosaïque", question: "Quelle place prend chaque thème et chaque affaire ?", from: "1", ready: true },
  { slug: "sismographes", name: "Sismographes", question: "Quand chaque thème a-t-il tremblé ?", from: "1", ready: true },
  { slug: "diptyque", name: "Diptyque", question: "Le monde d'un côté, moi de l'autre : qu'est-ce qui diffère ?", from: "1", ready: true },
  { slug: "radar", name: "Radar personnel", question: "Mes thèmes sont-ils bien couverts aujourd'hui ?", from: "1", ready: true },
  { slug: "echos", name: "Échos croisés", question: "Quelles news sont reprises par des mondes différents (presse, X, recherche) ?", from: "1", ready: true },
  // Galerie 3, familles « Comparer » et « Trier »
  { slug: "rang", name: "Rang dans son thème", question: "Cette reprise est-elle inhabituelle pour ce thème ?", from: "3", ready: true },
  { slug: "dispersion", name: "Profils de dispersion", question: "Dans quel thème la couverture varie-t-elle le plus ?", from: "3", ready: true },
  { slug: "poids-premier", name: "Poids du premier", question: "Une seule news concentre-t-elle l'attention sur X ?", from: "3", ready: true },
  { slug: "composition", name: "Dossiers à taille égale", question: "Deux affaires aussi fournies ont-elles la même ampleur ?", from: "3", ready: true },
  { slug: "podium", name: "Podium par thème", question: "Quelles sont les trois news qui comptent dans ce thème ?", from: "3", ready: true },
  { slug: "classement", name: "Classement qui bouge", question: "Quelle affaire a pris la tête, et quand ?", from: "3", ready: true },
  { slug: "labos", name: "Petits multiples par labo", question: "Quelle entreprise a eu la période la plus chargée ?", from: "3", ready: true },
  { slug: "palmares", name: "Palmarès sans doublon", question: "Quels titres couvrent le plus d'affaires sans répétition ?", from: "3", ready: true },
  { slug: "filtres", name: "Filtres avec aperçu", question: "Quel filtre resserre ma sélection sans la vider ?", from: "3", ready: true },
  { slug: "etages", name: "Tri à étages", question: "Parmi les majeures de même pertinence, laquelle est la plus récente ?", from: "3", ready: true },
  { slug: "quotas", name: "Sélection par quotas", question: "Que contient ma sélection si je réserve plus de place à un thème ?", from: "3", ready: true },
  { slug: "seuil", name: "Titres au seuil", question: "Quel article vais-je perdre si je relève mon seuil ?", from: "3", ready: true },
  { slug: "terminal", name: "Terminal", question: "Tout voir d'un coup, en lignes serrées et triables ?", from: "3", ready: true },
  { slug: "index", name: "Index de A à Z", question: "Où sont toutes les news sur ce nom ?", from: "3", ready: true },
  { slug: "entonnoir", name: "Entonnoir", question: "Sur tout ce qui a été collecté, que reste-t-il ?", from: "3", ready: true },
  { slug: "depuis", name: "Depuis mon passage", question: "Qu'ai-je manqué sur les affaires que je connais ?", from: "2", ready: false, needs: "l'heure de chaque lecture" },
  { slug: "face-a-face", name: "Face-à-face", question: "Où divergent les choix de deux labos ?", from: "2", ready: false, needs: "les acteurs de chaque news" },
  { slug: "accelerations", name: "Accélérations", question: "Quelle affaire prend ou perd de la vitesse ?", from: "2", ready: false, needs: "l'heure de chaque reprise" },
  { slug: "terrains", name: "Terrains d'effet", question: "Où cette annonce change-t-elle quelque chose ?", from: "2", ready: false, needs: "les pays concernés" },
  { slug: "ricochets", name: "Ricochets", question: "Qu'est-ce qui a déclenché quoi ?", from: "2", ready: false, needs: "les liens de cause à effet" },
  { slug: "edition", name: "Édition pliée", question: "Quelle édition puis-je lire jusqu'au bout ?", from: "2", ready: false },
  { slug: "barre", name: "À la barre", question: "Sur quel fait précis porte le désaccord ?", from: "2", ready: false, needs: "les affirmations et leurs auteurs" },
  { slug: "habitude", name: "Hors habitude", question: "Qu'est-ce qui détonne ?", from: "2", ready: false, needs: "l'historique des rédactions par thème" },
  { slug: "acteurs", name: "Carnet d'acteurs", question: "Qui agit sur plusieurs fronts ?", from: "2", ready: false, needs: "les acteurs de chaque news" },
  { slug: "angles-morts", name: "Angles morts", question: "Que manquerais-je en suivant une seule source ?", from: "2", ready: false },
  { slug: "banc", name: "Banc d'essai", question: "Quelles annonces de modèles sont comparables ?", from: "2", ready: false, needs: "les scores revendiqués" },
  { slug: "agenda", name: "Agenda des suites", question: "Quand revenir sur cette affaire ?", from: "2", ready: false, needs: "les échéances annoncées" },
  { slug: "chemins", name: "Chemins de lecture", question: "Où poursuivre ma lecture ?", from: "2", ready: false },
  { slug: "questions", name: "Questions ouvertes", question: "Quelle question reste en suspens dans chaque affaire ?", from: "C", ready: false, needs: "la question de chaque dossier" },
  { slug: "statut", name: "Confirmé, rapporté, rumeur", question: "Qu'est-ce qui est sûr, et qu'est-ce qui ne l'est pas encore ?", from: "C", ready: false, needs: "le degré de confirmation" },
];

export const viewBySlug = new Map(VIEWS.map((v) => [v.slug, v]));
