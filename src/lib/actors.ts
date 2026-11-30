/**
 * Acteurs repérés automatiquement : une seule liste pour tout le site (vues, filtres, Réglages).
 * Pas d'IA : une news rejoint un acteur quand son titre français contient un de ses mots repères (mot entier).
 * Emmanuel peut en masquer (table actor_prefs) ou en faire un de ses sujets suivis (bouton « Suivre » dans Réglages).
 */

/** Mot entier, y compris à côté de lettres accentuées (« métadonnées » ne compte pas pour Meta) */
export const word = (alts: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "iu");

export type Actor = {
  slug: string;
  name: string;
  /** Deux lettres pour les petites étiquettes */
  sym: string;
  /** Mots repères, lisibles (affichés dans Réglages, repris comme variantes quand on suit l'acteur) */
  words: string[];
  /** Grande entreprise suivie par défaut dans « Jours de silence » et la carte d'un sujet */
  major: boolean;
  test: (title: string) => boolean;
};

const DEFS: { name: string; sym: string; words: string[]; major?: boolean; extra?: RegExp }[] = [
  { name: "OpenAI", sym: "Oa", words: ["OpenAI", "ChatGPT", "Codex", "Sora", "Altman"], major: true, extra: /\bGPT-\d/i },
  { name: "Anthropic", sym: "An", words: ["Anthropic", "Claude", "Amodei"], major: true },
  { name: "Google", sym: "Go", words: ["Google", "Gemini", "DeepMind", "Alphabet"], major: true },
  { name: "Meta", sym: "Me", words: ["Meta", "Llama", "Zuckerberg"], major: true },
  { name: "Microsoft", sym: "Ms", words: ["Microsoft", "Copilot", "Azure"], major: true },
  { name: "Nvidia", sym: "Nv", words: ["Nvidia", "Blackwell", "Jensen Huang"], major: true },
  { name: "Apple", sym: "Ap", words: ["Apple", "iPhone", "Siri"], major: true },
  // Musk seul peut désigner Tesla ou SpaceX : il faut un indice xAI
  { name: "xAI", sym: "Xa", words: ["xAI", "Grok"], major: true },
  { name: "Mistral", sym: "Mi", words: ["Mistral"], major: true },
  { name: "Amazon", sym: "Am", words: ["Amazon", "AWS", "Alexa"], major: true },
  { name: "DeepSeek", sym: "Ds", words: ["DeepSeek"], major: true },
  { name: "Chine (labos)", sym: "Cn", words: ["Qwen", "Alibaba", "Moonshot", "Kimi", "Zhipu", "GLM", "Baidu", "Tencent", "ByteDance", "MiniMax"], major: true },
  { name: "Perplexity", sym: "Pe", words: ["Perplexity"] },
  { name: "Hugging Face", sym: "Hf", words: ["Hugging Face"] },
  { name: "Samsung", sym: "Sa", words: ["Samsung"] },
  { name: "Tesla", sym: "Te", words: ["Tesla"] },
  { name: "Figure AI", sym: "Fi", words: ["Figure AI"] },
  { name: "Boston Dynamics", sym: "Bd", words: ["Boston Dynamics"] },
  { name: "AMD", sym: "Ad", words: ["AMD"] },
  { name: "Intel", sym: "In", words: ["Intel"] },
  { name: "TSMC", sym: "Ts", words: ["TSMC"] },
  { name: "SoftBank", sym: "Sb", words: ["SoftBank"] },
  { name: "Union européenne", sym: "Ue", words: ["UE", "Union européenne", "Commission européenne"] },
  { name: "Gouvernement américain", sym: "Us", words: ["Maison-Blanche", "Maison Blanche", "administration Trump", "gouvernement américain", "Congrès américain", "Pentagone"] },
];

export const actorSlug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const ALL_ACTORS: Actor[] = DEFS.map((d) => {
  const re = word(d.words.map(escape).join("|"));
  return { slug: actorSlug(d.name), name: d.name, sym: d.sym, words: d.words, major: !!d.major, test: (x: string) => re.test(x) || !!d.extra?.test(x) };
});

export const actorBySlug = new Map(ALL_ACTORS.map((a) => [a.slug, a]));

/** Clé de comparaison d'un nom (« OpenAi » = « OpenAI ») */
export const nameKey = (s: string) => actorSlug(s);

/**
 * Acteurs à proposer : sans ceux qu'Emmanuel a masqués, ni ceux qui portent le nom d'un de ses sujets
 * (son sujet « OpenAI » remplace l'acteur OpenAI, pour ne pas montrer deux fois la même chose).
 */
export function visibleActors(hidden: Iterable<string>, topicNames: string[] = []): Actor[] {
  const off = new Set(hidden);
  const mine = new Set(topicNames.map(nameKey));
  return ALL_ACTORS.filter((a) => !off.has(a.slug) && !mine.has(nameKey(a.name)));
}

/**
 * Listes « vivantes » lues par les vues : on les vide et les remplit sur place à chaque ouverture de page
 * (applyHiddenActors), pour que les acteurs masqués disparaissent de toutes les vues sans changer leurs imports.
 * Le réglage est le même pour toutes les requêtes (un seul lecteur) : pas de mélange possible entre visiteurs.
 */
export const WIDE_ACTORS: Actor[] = [...ALL_ACTORS];
/** Grandes entreprises, au format des premières vues : [nom, test] */
export const MAJOR_ACTORS: [string, (title: string) => boolean][] = ALL_ACTORS.filter((a) => a.major).map((a) => [a.name, a.test]);

export function applyHiddenActors(hidden: Iterable<string>) {
  const off = new Set(hidden);
  const wide = ALL_ACTORS.filter((a) => !off.has(a.slug));
  WIDE_ACTORS.splice(0, WIDE_ACTORS.length, ...wide);
  MAJOR_ACTORS.splice(0, MAJOR_ACTORS.length, ...wide.filter((a) => a.major).map((a) => [a.name, a.test] as [string, (t: string) => boolean]));
}
