/**
 * Format lu par Beyond (projet Atlas, 31/12) : une ligne JSON d'en-tête avec le nombre exact de news, puis une ligne
 * par news. Un écart (nombre faux, catégorie inconnue, date future) fait refuser tout le fichier. Un titre long, non :
 * Beyond le coupe lui-même à l'affichage.
 * Fonctions pures, sans lecture en base.
 */
export type BeyondNews = {
  id: string;
  titre: string;
  resume?: string;
  /** Présent seulement quand `resume` est en français faute de texte anglais, alors que le titre ne l'est pas */
  resume_langue?: "fr";
  /** Version française, présente seulement quand la carte du site propose Anglais | Français ; contexte et lecture ne changent pas */
  titre_fr?: string;
  resume_fr?: string;
  categorie: "ia" | "robotique" | "technologie";
  sujet?: string;
  importance: "majeur" | "notable" | "mineur";
  source: string;
  sources: number;
  /** Les deux scores de la carte, entiers de 0 à 100. La pertinence et la zone disent les goûts d'Emmanuel : envoyées avec son accord, pour Beyond 2D (31/12) */
  popularite: number;
  pertinence: number;
  /** Étage du Briefing */
  zone: "une" | "pourtoi" | "notables" | "enbref";
  /** Place dans la zone, à partir de 1, de la plus pertinente à la moins pertinente */
  rang: number;
  /** Heure de Dubaï avec décalage, jamais dans le futur */
  date: string;
  /** Point du globe : longitude d'abord, puis latitude ; absent quand l'endroit n'est pas clair (voir beyond-lieu.ts) */
  lieu?: [longitude: number, latitude: number];
  adresse: string;
  /** Fichier du dossier images\ de Beyond : logo d'un suivi, sinon fond d'Atlas */
  image?: string;
  /** Lien direct de l'article d'origine (bouton Source) */
  source_adresse?: string;
  /** Onglets de la carte ouverte ; absent : pas de bouton (voir beyond-card.ts) */
  contexte?: BeyondContexte;
  lecture?: BeyondLecture;
};
export type BeyondContexte = {
  pourquoi?: string;
  confiance: { niveau: "Officiel" | "Rapporté" | "Rumeur"; texte: string };
  /** Dans l'ordre du temps ; fiabilité de 1 à 5 */
  chronologie: {
    date: string;
    type: "article" | "x" | "discussion";
    nom: string;
    adresse?: string;
    fiabilite?: number;
    fiabilite_texte?: string;
    heure_de_reperage?: true;
    detail?: string;
    discussion?: string;
    citation?: string;
  }[];
  reperee: string;
};
export type BeyondLecture = {
  type: "version_longue" | "article";
  mention: string;
  minutes: number;
  parties: { titre?: string; paragraphes: string[] }[];
};
export type BeyondFeed = { maj: string; news: BeyondNews[] };

/** Titre envoyé entier : simple garde-fou (le plus long vu : 293 signes). Le programme du PC (scripts/beyond-pc) refuse au-delà de 1 000 */
export const TITRE_MAX = 1000;
/** Beyond 3D refuse une ligne de plus de 20 000 signes ; Atlas demande 18 000 au plus */
export const LIGNE_MAX = 18_000;
/** Beyond 3D refuse un fichier de 1 000 000 d'octets ou plus, le programme du PC au-delà de 1 Mo : une marge, mesurée en octets */
export const FICHIER_MAX = 900_000;
export const RESUME_MAX = 400;
/** Champ neuf, sans limite chez Beyond : simple garde-fou (le plus long vu : 518 signes) */
export const RESUME_FR_MAX = 1000;
export const SUJET_MAX = 40;
export const SOURCE_MAX = 80;
/** Beyond refuse au-delà de 48 h : une heure de marge pour la mémoire et le délai avant lecture */
export const AGE_MAX_MS = 47 * 3600_000;

/** Adresse publique en https, sans barre finale, quelle que soit la forme reçue */
export const httpsSite = (s: string) => `https://${s.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;

/** Nos thèmes vers les 3 catégories de Beyond ; un thème absent ou nouveau va dans « technologie » */
const CATEGORIES: Record<string, BeyondNews["categorie"]> = { llm: "ia", recherche: "ia", outils: "ia", robotique: "robotique", business: "technologie", regulation: "technologie" };
export const categorieOf = (theme: string | null): BeyondNews["categorie"] => (theme && Object.hasOwn(CATEGORIES, theme) ? CATEGORIES[theme] : "technologie");

/** Les 12 fonds d'Atlas (31/12) : une image inconnue de Beyond ne s'afficherait pas */
const IMAGES: Record<BeyondNews["categorie"], string[]> = {
  ia: ["reseau.jpg", "reseau2.jpg", "serveur.jpg", "serveur2.jpg"],
  robotique: ["bras.jpg", "bras2.jpg", "drone.jpg", "drone2.jpg"],
  technologie: ["puce.jpg", "puce2.jpg", "batterie.jpg", "satellite.jpg"],
};

/**
 * Logos des suivis, choisis par Emmanuel (D-0207, 1/01/2027) : fichier du dossier images\ de Beyond (à déposer sur le PC avant
 * de le citer ici), et noms qui désignent le suivi dans un titre. Du plus précis (produit) au plus large (entreprise).
 */
const SUIVIS: Record<string, { image: string; produit?: true; noms: RegExp }> = Object.fromEntries(
  (
    [
      ["claude-code", true, "claude code"],
      ["claude-modeles", true, "claude(?! code)|opus|sonnet|haiku"],
      ["chatgpt", true, "chatgpt"],
      ["gemini", true, "gemini"],
      ["anthropic", false, "anthropic|claude|amodei"],
      ["openai", false, "openai|sam altman"],
      ["google", false, "google"],
      ["amazon", false, "amazon|aws"],
    ] as const
  ).map(([slug, produit, noms]) => [slug, { image: `suivi-${slug}.jpg`, ...(produit && { produit }), noms: new RegExp(`(?<![\\p{L}\\p{N}])(?:${noms})(?![\\p{L}\\p{N}])`, "iu") }]),
);
const SUIVI_MOTS = 5;

/**
 * Logos possibles d'une news, du meilleur au moins bon : les suivis auxquels elle est rattachée et que nomment les 5 premiers
 * mots du titre affiché, à défaut ceux du titre français ; un produit avant une entreprise, puis le premier nommé.
 * Cité plus loin (« …, derrière OpenAI »), le suivi n'est pas le sujet de la news : pas de logo.
 */
export function logosOf(titres: (string | null | undefined)[], slugs: string[]): string[] {
  const suivis = Object.keys(SUIVIS).filter((slug) => slugs.includes(slug)).map((slug) => SUIVIS[slug]);
  for (const t of titres) {
    const titre = (t ?? "").replace(/\s+/g, " ").trim();
    // Mots placés avant le nom ; une ponctuation isolée (« : ») ne compte pas
    const avant = (at: number) => titre.slice(0, at).split(" ").filter((m) => /[\p{L}\p{N}]/u.test(m)).length;
    const nommes = suivis.map((s) => ({ s, at: titre.search(s.noms) })).filter((x) => x.at >= 0 && avant(x.at) < SUIVI_MOTS);
    if (nommes.length) return nommes.sort((a, b) => Number(!a.s.produit) - Number(!b.s.produit) || a.at - b.at).map((x) => x.s.image);
  }
  return [];
}

const ZONES = ["une", "pourtoi", "notables", "enbref"];

/**
 * Image de chaque news : un logo de suivi, chacun servi une seule fois (demande d'Atlas) à la news la mieux placée ;
 * sinon un fond de sa catégorie, choisi d'après son numéro, en évitant les 2 derniers de la même catégorie.
 */
export function withImages(news: BeyondNews[], logos: Map<string, string[]> = new Map()): BeyondNews[] {
  const logoDe = new Map<string, string>();
  const pris = new Set<string>();
  for (const n of [...news].sort((a, b) => ZONES.indexOf(a.zone) - ZONES.indexOf(b.zone) || a.rang - b.rang)) {
    const libre = logos.get(n.id)?.find((x) => !pris.has(x));
    if (!libre) continue;
    pris.add(libre);
    logoDe.set(n.id, libre);
  }
  const recent: Partial<Record<BeyondNews["categorie"], string[]>> = {};
  return news.map((n) => {
    const logo = logoDe.get(n.id);
    if (logo) return { ...n, image: logo };
    const all = IMAGES[n.categorie];
    const seen = recent[n.categorie] ?? [];
    const start = Number(n.id.replace(/\D/g, "")) % all.length;
    const image = [...all.slice(start), ...all.slice(0, start)].find((x) => !seen.includes(x)) ?? all[start];
    recent[n.categorie] = [image, ...seen].slice(0, 2);
    return { ...n, image };
  });
}

/** Entier de 0 à 100 ; 0 si la valeur manque */
export const score = (n: number | null) => Math.max(0, Math.min(100, Math.round(n ?? 0) || 0));

/** Numérote chaque zone par pertinence ; à égalité, l'ordre reçu (celui du Briefing) est gardé */
export function withRangs(news: Omit<BeyondNews, "rang">[]): BeyondNews[] {
  const next = { une: 1, pourtoi: 1, notables: 1, enbref: 1 };
  return [...news].sort((a, b) => b.pertinence - a.pertinence).map((n) => ({ ...n, rang: next[n.zone]++ }));
}

/** Coupe entre deux mots, avec « … », sans dépasser max signes ; une seule ligne */
export function cut(text: string, max: number): string {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const head = s.slice(0, max - 1);
  const sp = s[max - 1] === " " ? head.length : head.lastIndexOf(" ");
  // Jamais un emoji ou un caractère rare coupé en deux
  return `${(sp >= max * 0.6 ? head.slice(0, sp) : head).replace(/[\uD800-\uDBFF]$/, "").replace(/[\s,;:–-]+$/, "")}…`;
}

/** Ligne trop longue pour Beyond : on retire Lecture, puis Contexte, puis Source (bouton absent), jamais la news */
export function allege(n: BeyondNews): BeyondNews {
  const out = { ...n };
  for (const champ of ["lecture", "contexte", "source_adresse"] as const) if (JSON.stringify(out).length > LIGNE_MAX) delete out[champ];
  return out;
}

/** Fichier trop gros : on retire Lecture, puis Contexte, des dernières news « En bref » ; jamais une news, ni un étage du Briefing */
export function allegeFichier(news: BeyondNews[], max = FICHIER_MAX): BeyondNews[] {
  const octets = (x: unknown) => Buffer.byteLength(JSON.stringify(x)) + 1;
  const out = news.map((n) => ({ ...n }));
  // L'en-tête tient largement dans 200 octets
  let total = 200 + out.reduce((t, n) => t + octets(n), 0);
  const dernieres = out.filter((n) => n.zone === "enbref").sort((a, b) => b.rang - a.rang);
  for (const champ of ["lecture", "contexte"] as const)
    for (const n of dernieres) {
      if (total <= max) return out;
      const avant = octets(n);
      delete n[champ];
      total -= avant - octets(n);
    }
  return out;
}

/** 2026-12-31T11:30:00+04:00 (Dubaï : pas d'heure d'été) */
export const dubai = (ms: number) => `${new Date(ms + 4 * 3600_000).toISOString().slice(0, 19)}+04:00`;

export const toJsonl = ({ maj, news }: BeyondFeed) => [{ format: 1, maj, nombre: news.length }, ...news].map((x) => JSON.stringify(x)).join("\n") + "\n";
