/**
 * Page Statut : forme des données lues côté serveur (src/lib/statut.ts) et passées telles quelles au client
 * (src/components/statut). Tout est sérialisable : dates en millisecondes, aucun objet Date.
 * Chaque style de la page (S5, S6, puis S1 à S4 et S7) reçoit ce même objet.
 */

/** Étapes de la chaîne. « notation » vient de scoring_runs, les autres de runs. */
export type StepKind = "collect" | "collect_x" | "embed" | "score" | "xlink" | "regroup" | "notation" | "other";

export type StatutRun = {
  id: string;
  kind: StepKind;
  /** « running » : ligne sans fin de passage, démarrée récemment */
  status: "ok" | "partial" | "error" | "running";
  start: number;
  end: number | null;
  /** Collecte : articles nouveaux (somme des « N nouveaux ») ; collecte X : posts nouveaux */
  newItems?: number;
  /** Nombre de sources (ou de comptes X) lues pendant le passage */
  seen?: number;
  /** Sources en échec pendant le passage (3 premières), et leur nombre */
  failed?: { name: string; message: string }[];
  failedCount?: number;
  /** Collecte X : comptes reportés faute de temps */
  deferred?: number;
  /** Collecte X : comptes non lus parce que le compte de lecture est en pause (refus ou verrouillage de X) */
  paused?: number;
  /** Collecte X : raison de la pause du compte de lecture (ex. « Compte X verrouillé par X ») */
  xPause?: string;
  /** Collecte X : comptes suivis par le compte de lecture (fil Abonnements) */
  followed?: number;
  /** Étapes de fin en échec (nettoyage, tendances…) */
  stepErrors?: { step: string; message: string }[];
  error?: string;
  /** Notation : news notées et doublons regroupés (lignes « score » du même passage) */
  scored?: number;
  merged?: number;
  /** Notation : coût du passage, en dollars */
  cost?: number;
  /** Empreintes : news traitées et liens trouvés */
  done?: number;
  links?: number;
  /**
   * Collecte : lancée par le secours (:55) plutôt que par le planning (:39). Pas encore enregistré dans runs :
   * toujours null pour l'instant ; la page parle alors de collecte « tardive » (partie après :50), sans deviner qui l'a lancée.
   */
  secours?: boolean | null;
  /** Ligne déjà comptée dans un passage de notation (score, xlink, regroup) : pas de ligne à part dans le journal */
  attached?: boolean;
};

export type FailingSource = { name: string; kind: string; error: string; consecutive: number; lastAt: number | null };

export type StatutData = {
  generatedAt: number;
  /** Passages des 48 dernières heures, du plus ancien au plus récent ; null si la lecture a échoué */
  runs: StatutRun[] | null;
  /** Lectures réussies : une lecture ratée donne un état « inconnu », jamais une fausse alerte */
  reads: { runs: boolean; notations: boolean; sources: boolean; queue: boolean; dbSize: boolean; archive: boolean };
  /** failing : les 50 premières ; failingTotal : le compte exact (null si la lecture a échoué) */
  sources: { active: number | null; failing: FailingSource[] | null; failingTotal: number | null };
  /** News en attente de tri (non notées, 72 dernières heures) */
  queue: number | null;
  /** Taille de la base en Mo (fonction db_size_bytes, 1 Mo = 1 000 000 octets comme dans Réglages) ; null si illisible */
  dbSizeMb: number | null;
  /** Archive froide : dernier jour vérifié (archive_days) et dernière tentative (archive_attempts) ; null si illisible */
  archive: {
    lastDay: string | null;
    verifiedAt: number | null;
    bytes: number | null;
    attemptDay: string | null;
    attemptAt: number | null;
    attemptRejected: boolean;
    attemptReason: string | null;
  } | null;
};

/** Planning, en minutes après l'heure pleine (UTC ; Dubaï a les mêmes minutes) */
/** Plafond de la base (offre gratuite), et seuil d'alerte repris de Réglages */
export const DB_LIMIT_MB = 500;
export const DB_WARN_MB = 400;

/**
 * Minutes de départ. Depuis le 2026-12-01 : collecte chaque heure à :39 (chaque passage relance le suivant). Tri IA
 * toutes les NOTATION_EVERY heures à :14, aux heures UTC 1, 5, 9, 13, 17, 21 (heure locale 5, 9, 13, 17, 21, 1) depuis
 * le 11/12 : à :59 il arrivait au regroupement vers :07, pile à la fin de la collecte X qui sature la base. Plus de collecte de secours : `secours` reste
 * pour l'affichage des anciens passages, aucun départ n'est attendu à cette minute.
 */
export const SCHEDULE = { collect: 39, x: 43, secours: 54, notation: 14 } as const;
/** Heures UTC du tri : celles dont le reste par NOTATION_EVERY vaut NOTATION_HOUR (1 : 1 h, 5 h, 9 h… UTC) */
export const NOTATION_HOUR = 1;
/** Le tri IA tourne toutes les 4 heures (choix d'Emmanuel du 2026-12-01, limite d'abonnement) */
export const NOTATION_EVERY = 4;

/** Styles de la page (onglets, mémorisés dans ?style=). S1 à S4 et S7 viendront s'ajouter ici. */
export const STYLE_IDS = ["s5", "s6", "s1", "s2", "s3", "s4", "s7"] as const;
export type StyleId = (typeof STYLE_IDS)[number];
export const DEFAULT_STYLE: StyleId = "s5";
export const isStyleId = (v: unknown): v is StyleId => typeof v === "string" && (STYLE_IDS as readonly string[]).includes(v);
