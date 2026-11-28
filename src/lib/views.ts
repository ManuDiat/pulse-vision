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
  { slug: "loupe-semaine", name: "Semaine rejouable", question: "Quand chaque affaire a-t-elle démarré, et laquelle a enflé le plus vite ?", from: "1", ready: false },
  { slug: "sujet", name: "Carte d'un sujet suivi", question: "Que se passe-t-il autour d'OpenAI (ou d'un autre sujet) ?", from: "1", ready: false },
  { slug: "archipel", name: "Archipel", question: "Quelles affaires sont liées entre elles ?", from: "1", ready: false },
  { slug: "metro", name: "Métro des affaires", question: "Comment chaque affaire avance-t-elle, station par station ?", from: "1", ready: false },
  { slug: "calendrier", name: "Calendrier thermique", question: "Quels jours ont été chargés, et sur quoi ?", from: "1", ready: false },
  { slug: "riviere", name: "Rivière des thèmes", question: "Quel thème a pris le dessus cette semaine ?", from: "1", ready: false },
  { slug: "mosaique", name: "Mosaïque", question: "Quelle place prend chaque thème et chaque affaire ?", from: "1", ready: false },
  { slug: "sismographes", name: "Sismographes", question: "Quand chaque thème a-t-il tremblé ?", from: "1", ready: false },
  { slug: "diptyque", name: "Diptyque", question: "Le monde d'un côté, moi de l'autre : qu'est-ce qui diffère ?", from: "1", ready: false },
  { slug: "radar", name: "Radar personnel", question: "Mes thèmes sont-ils bien couverts aujourd'hui ?", from: "1", ready: false },
  { slug: "echos", name: "Échos croisés", question: "Quelles news sont reprises par des mondes différents (presse, X, recherche) ?", from: "1", ready: false },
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
