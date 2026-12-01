// Outils de normalisation pour le dédoublonnage et le regroupement.

export const TRACKING_PARAMS = /^(utm_|ref$|ref_src$|fbclid$|gclid$|mc_cid$|mc_eid$|source$|cmpid$|smid$)/i;

export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    u.hostname = u.hostname.replace(/^(www\.|m\.|mobile\.)/, "").toLowerCase();
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key);
    }
    // arXiv : abs/xxxx, pdf/xxxx et versions vN pointent vers le même papier
    if (u.hostname === "arxiv.org") {
      const m = u.pathname.match(/(\d{4}\.\d{4,5})/);
      if (m) return `arxiv.org/abs/${m[1]}`;
    }
    let path = u.pathname.replace(/\/+$/, "");
    if (path === "") path = "/";
    const qs = u.searchParams.toString();
    return `${u.hostname}${path}${qs ? "?" + qs : ""}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

const STOPWORDS = new Set(
  (
    "the a an and or of to in on for with by at from as is are was were be its it this that " +
    "new how why what who your you we our their his her has have just now after into over " +
    "le la les un une des du de et ou en au aux pour par sur avec dans est sont son sa ses ce cette " +
    "show hn ask"
  ).split(" "),
);

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9.+\- ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .join(" ");
}

export function titleTokens(norm: string): Set<string> {
  return new Set(norm.split(" ").filter(Boolean));
}

/**
 * Trigrammes d'un texte, comme l'extension pg_trgm de PostgreSQL : minuscules, mots faits de lettres et de
 * chiffres (accents gardés), chaque mot bordé de deux espaces devant et d'un derrière.
 */
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const c = [" ", " ", ...w, " "];
    for (let i = 0; i + 2 < c.length; i++) out.add(c[i] + c[i + 1] + c[i + 2]);
  }
  return out;
}

/** Similarité de deux ensembles de trigrammes (similarity() de pg_trgm) : communs / réunis */
export function trigramSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const t of small) if (big.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Similarité de Jaccard entre deux ensembles de mots. */
export function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

export function stripHtml(html: string | undefined | null, max = 600): string | null {
  if (!html) return null;
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

// Filtre « parle d'IA ? » pour les sources généralistes (HN, médias généralistes…)
const AI_PATTERN = new RegExp(
  [
    "\\bai\\b", "\\ba\\.i\\.", "\\bia\\b", "intelligence artificielle", "artificial intelligence",
    "\\bllms?\\b", "language model", "mod[eè]le de langage", "\\bgpt", "chatgpt", "openai", "anthropic",
    "\\bclaude\\b", "gemini", "deepmind", "mistral", "\\bllama", "hugging ?face", "copilot", "\\bagents?\\b",
    "machine learning", "deep learning", "neural", "neuronal", "transformer", "diffusion", "\\brag\\b",
    "fine-?tun", "inference", "inférence", "\\bgpu", "nvidia", "robot", "humano[iï]d", "autonomous",
    "autonome", "self-driving", "waymo", "tesla optimus", "\\bxai\\b", "\\bgrok\\b", "deepseek", "qwen",
    "perplexity", "cursor", "\\bmcp\\b", "embedding", "multimodal", "\\bagi\\b", "superintelligence",
    // Sources étrangères (le « AI » collé à un idéogramme est déjà pris par \bai\b)
    "人工知能", "機械学習", "ロボット", "ヒューマノイド", "人工智能", "大模型", "机器人", "機器人", "智能体", "具身",
    "인공지능", "로봇", "생성형", "에이전트", "휴머노이드", "\\bki\\b", "künstliche intelligenz", "roboter", "sprachmodell",
    "inteligencia artificial", "intelig[eê]ncia artificial", "intelligenza artificiale", "robô", "нейросет", "искусственн",
    "(^|[^а-яё])ии([^а-яё]|$)", "בינה מלאכותית", "trí tuệ nhân tạo",
  ].join("|"),
  "i",
);

export function looksLikeAI(text: string): boolean {
  return AI_PATTERN.test(text);
}
