/**
 * Catalogue des vues : toutes celles qu'Emmanuel a voulu essayer (galeries du 28/11).
 * Chaque ouverture est comptée (table view_usage) pour supprimer plus tard celles qui ne servent pas.
 * `ready` : vue construite ; sinon elle est listée « à venir » avec ce qui lui manque.
 */
export type ViewDef = {
  slug: string;
  name: string;
  question: string;
  /** Galerie d'origine : 1 (première planche), 2 (Codex, deuxième planche), C (idée de Claude), 3 (troisième planche), 4 (quatrième planche) */
  from: "1" | "2" | "3" | "4" | "C";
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
  { key: "toi", name: "Toi et explorer" },
  { key: "objets", name: "Téléphone et objets" },
  { key: "mots", name: "Mots et lecture" },
  { key: "sources", name: "Les sources" },
  { key: "controle", name: "Contrôle de l'algo" },
] as const;
export type Family = (typeof FAMILIES)[number]["key"];
const FAMILY_OF: Record<string, Family> = {
  matrice: "comparer", radar: "comparer", rang: "comparer", dispersion: "comparer", "poids-premier": "comparer", composition: "comparer", podium: "comparer", labos: "comparer", "face-a-face": "comparer", banc: "comparer",
  silence: "temps", durees: "temps", intervalles: "temps", anneaux: "temps", horloge: "temps", nuit: "temps", "demi-vie": "temps", heures: "temps", "loupe-semaine": "temps", metro: "temps", calendrier: "temps", riviere: "temps", sismographes: "temps", classement: "temps", depuis: "temps", accelerations: "temps", agenda: "temps",
  filtres: "trier", etages: "trier", quotas: "trier", seuil: "trier",
  archipel: "liens", ricochets: "liens", "graphe-acteurs": "liens", cotoie: "liens", chemin: "liens", "dossiers-lies": "liens", passerelles: "liens", appartenances: "liens", voisinages: "liens", toile: "liens", "memoire-acteur": "liens", "avant-coureurs": "liens", relais: "liens", acteurs: "liens", terrains: "liens",
  accord: "toi", suspens: "toi", exemple: "toi", gouts: "toi", retrait: "toi", croisees: "toi", couverture: "toi", sensible: "toi", curseur: "toi", "deux-periodes": "toi", "essai-sujet": "toi", focus: "toi", outils: "toi", mixage: "toi",
  "index-pouce": "objets", "bandeau-contexte": "objets", "sous-pression": "objets", widget: "objets", stories: "objets", "une-main": "objets", defilant: "objets", notification: "objets", etagere: "objets", eprouvettes: "objets", meteo: "objets", bourse: "objets", feux: "objets", skyline: "objets", periodique: "objets",
  chiffres: "mots", concordance: "mots", expressions: "mots", citations: "mots", lexique: "mots", marge: "mots", incipits: "mots", sigles: "mots", bristol: "mots", orphelines: "controle", consequence: "comparer", index: "mots",
  duels: "sources", ticket: "sources", binomes: "sources", "tableau-sources": "sources", premiers: "sources", suiveurs: "sources", "sans-elle": "sources", "carte-source": "sources", endormies: "sources", exclusivites: "sources", horaires: "sources", "mur-sources": "sources", "source-sujet": "sources",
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
  // Lot 5 : liens et acteurs (galeries 3 et 4)
  { slug: "graphe-acteurs", name: "Graphe des acteurs", question: "Qui est au cœur des affaires du moment ?", from: "3", ready: true },
  { slug: "cotoie", name: "Qui côtoie qui", question: "Quels acteurs apparaissent souvent ensemble ?", from: "3", ready: true },
  { slug: "chemin", name: "Chemin entre deux acteurs", question: "Par quelles news passe-t-on d'un acteur à l'autre ?", from: "4", ready: true },
  { slug: "dossiers-lies", name: "Dossiers liés", question: "Quelles affaires partagent les mêmes acteurs ?", from: "4", ready: true },
  { slug: "passerelles", name: "Dossiers passerelles", question: "Quelle affaire relie deux de mes sujets ?", from: "3", ready: true },
  { slug: "appartenances", name: "Table des appartenances", question: "Quelles news réunissent exactement les mêmes acteurs et le même thème ?", from: "3", ready: true },
  { slug: "voisinages", name: "Carte des voisinages", question: "Quelles news se ressemblent malgré des dossiers différents ?", from: "3", ready: true },
  { slug: "toile", name: "Toile d'un mot", question: "Tout ce qui tourne autour d'un mot peu courant ?", from: "3", ready: true },
  { slug: "skyline", name: "Skyline des acteurs", question: "Quel acteur domine la ville en ce moment ?", from: "3", ready: true },
  { slug: "periodique", name: "Tableau périodique des acteurs", question: "Qui sont les éléments du moment ?", from: "3", ready: true },
  { slug: "memoire-acteur", name: "Mémoire d'un acteur", question: "Qu'a fait cet acteur, jour après jour ?", from: "4", ready: true },
  { slug: "avant-coureurs", name: "Avant-coureurs", question: "Quelles news discrètes annonçaient une affaire majeure ?", from: "4", ready: true },
  { slug: "relais", name: "Relais entre thèmes", question: "Qu'est-ce qui suit une annonce, dans quel thème ?", from: "3", ready: true },
  // Lot 6 : toi et explorer (galerie 3)
  { slug: "accord", name: "Accord avec mes avis", question: "Les scores de pertinence correspondent-ils à mes avis ?", from: "3", ready: true },
  { slug: "suspens", name: "Avis en suspens", question: "Où puis-je compléter mes avis en quelques gestes ?", from: "3", ready: true },
  { slug: "exemple", name: "Recherche par exemple", question: "Que retrouver à partir d'une news que j'ai aimée ?", from: "3", ready: true },
  { slug: "gouts", name: "Ma courbe de goûts", question: "Qu'est-ce que l'IA a appris de moi, thème par thème ?", from: "3", ready: true },
  { slug: "retrait", name: "Retrait simulé", question: "À quoi ressemble ma sélection sans l'affaire dominante ?", from: "3", ready: true },
  { slug: "croisees", name: "Sélections croisées", question: "Quelles majeures échappent à ma sélection, et l'inverse ?", from: "3", ready: true },
  { slug: "couverture", name: "Couverture minimale", question: "Quelles quelques news couvrent tous mes sujets ?", from: "3", ready: true },
  { slug: "sensible", name: "Classement sensible", question: "Mon premier choix tient-il surtout à sa fraîcheur ?", from: "3", ready: true },
  { slug: "curseur", name: "Curseur populaire ou pour moi", question: "Que lire si je pense au monde, ou à moi ?", from: "3", ready: true },
  { slug: "deux-periodes", name: "Comparer deux périodes", question: "Qu'est-ce qui a changé entre le début et la fin de la période ?", from: "3", ready: true },
  { slug: "essai-sujet", name: "Essayer un sujet", question: "Que verrais-je si je suivais ce sujet ?", from: "3", ready: true },
  { slug: "focus", name: "Mode focus", question: "Lire une news à la fois, sans rien autour ?", from: "3", ready: true },
  { slug: "outils", name: "Ça change quoi pour mes outils", question: "Quelles news touchent les outils que j'utilise ?", from: "3", ready: true },
  { slug: "mixage", name: "Table de mixage", question: "Et si je réglais moi-même le poids de chaque thème ?", from: "3", ready: true },
  // Lot 7 : téléphone et objets (galerie 3)
  { slug: "index-pouce", name: "Index au pouce", question: "Retrouver un titre dont je ne retiens qu'un mot ?", from: "3", ready: true },
  { slug: "bandeau-contexte", name: "Bandeau de contexte", question: "Quel article suis-je en train de lire ?", from: "3", ready: true },
  { slug: "sous-pression", name: "Titre sous pression", question: "Vérifier le contenu sans perdre ma place ?", from: "3", ready: true },
  { slug: "widget", name: "Widget écran verrouillé", question: "Que retenir sans ouvrir le téléphone ?", from: "3", ready: true },
  { slug: "stories", name: "Stories par dossier", question: "Rattraper une affaire en quelques tapotements ?", from: "3", ready: true },
  { slug: "une-main", name: "Liste à une main", question: "Trier mes news d'une seule main, dans le métro ?", from: "3", ready: true },
  { slug: "defilant", name: "Bandeau défilant", question: "Voir les titres du moment défiler en haut de la page ?", from: "3", ready: true },
  { slug: "notification", name: "Notification du matin", question: "Que dirait la notification du matin ?", from: "3", ready: true },
  { slug: "etagere", name: "Étagère des dossiers", question: "Quelles affaires font un vrai livre, lesquelles une brochure ?", from: "3", ready: true },
  { slug: "eprouvettes", name: "Éprouvettes par thème", question: "Quel thème déborde en ce moment ?", from: "3", ready: true },
  { slug: "meteo", name: "Météo de l'IA", question: "Quel temps fait-il sur chaque thème ?", from: "3", ready: true },
  { slug: "bourse", name: "Bourse des sujets", question: "Quels sujets montent, lesquels baissent ?", from: "3", ready: true },
  { slug: "feux", name: "Feux des sujets suivis", question: "Lequel de mes sujets demande mon attention ?", from: "3", ready: true },
  // Lot 8 : mots et lecture (galerie 3)
  { slug: "chiffres", name: "Chiffres en contexte", question: "À quoi correspond exactement ce chiffre ?", from: "3", ready: true },
  { slug: "concordance", name: "Concordance alignée", question: "Dans quel sens les titres emploient-ils ce mot ?", from: "3", ready: true },
  { slug: "expressions", name: "Expressions distinctives", question: "Quel vocabulaire distingue chaque thème du reste ?", from: "3", ready: true },
  { slug: "citations", name: "Citations détachées", question: "Quels mots les titres présentent-ils comme une citation ?", from: "3", ready: true },
  { slug: "lexique", name: "Lexique de la période", question: "Quels mots nouveaux sont apparus, et dans quel sens ?", from: "3", ready: true },
  { slug: "marge", name: "Recherche en marge", question: "Mon sujet occupe-t-il tout l'article ou un paragraphe ?", from: "3", ready: true },
  { slug: "incipits", name: "Sommaire par incipits", question: "Quel passage mérite une lecture complète ?", from: "3", ready: true },
  { slug: "sigles", name: "Lexique en marge", question: "Que désigne ce sigle dans cet article ?", from: "3", ready: true },
  { slug: "bristol", name: "Fiche bristol", question: "Qui, quoi, quand, combien, en un coup d'œil ?", from: "3", ready: true },
  { slug: "orphelines", name: "Étiquettes orphelines", question: "Quel sujet paraît vide alors qu'un titre en parle ?", from: "3", ready: true },
  { slug: "consequence", name: "Échelle de conséquence", question: "Qu'est-ce qui change vraiment quelque chose ?", from: "3", ready: true },
  { slug: "duels", name: "Duels de vitesse", question: "Entre deux rédactions, qui publie en premier ?", from: "4", ready: true },
  { slug: "ticket", name: "Ticket de retard", question: "Combien de temps après la première, et avant d'entrer dans Pulse ?", from: "4", ready: true },
  { slug: "binomes", name: "Binômes complémentaires", question: "Ce que deux rédactions couvrent seules ou ensemble ?", from: "4", ready: true },
  { slug: "tableau-sources", name: "Tableau de bord des sources", question: "Que pèse chaque rédaction ?", from: "4", ready: true },
  { slug: "premiers", name: "Premiers sur l'info", question: "Qui publie en premier sur les grosses news ?", from: "4", ready: true },
  { slug: "suiveurs", name: "Suiveurs", question: "Qui suit vite, qui suit tard ?", from: "4", ready: true },
  { slug: "sans-elle", name: "Ce que je perds sans elle", question: "Quelles news n'arrivent que par cette rédaction ?", from: "4", ready: true },
  { slug: "carte-source", name: "Carte de visite d'une source", question: "Qui est cette rédaction, en un coup d'œil ?", from: "4", ready: true },
  { slug: "endormies", name: "Sources endormies", question: "Quelles sources n'apportent plus rien, et pourquoi ?", from: "4", ready: true },
  { slug: "exclusivites", name: "Exclusivités devenues majeures", question: "Quels scoops sont devenus des affaires majeures ?", from: "4", ready: true },
  { slug: "horaires", name: "Horaires des sources", question: "À quelle heure publie chaque rédaction ?", from: "4", ready: true },
  { slug: "mur-sources", name: "Mur des sources", question: "Quelles sources ont apporté le plus ?", from: "4", ready: true },
  { slug: "source-sujet", name: "Source par sujet", question: "Quelle rédaction couvre mes sujets suivis ?", from: "4", ready: true },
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
