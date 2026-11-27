import "server-only";
import { checkPublicUrl } from "./url";

/**
 * Lecture rapide d'un site ou d'un flux depuis les Réglages : reconnaît le type de source
 * à partir d'un lien collé, trouve le flux RSS d'un site et donne un aperçu des derniers titres.
 * Requêtes bornées (durée, taille, redirections vérifiées une à une) : seule la collecte lit vraiment les flux.
 */

const UA = "Mozilla/5.0 (compatible; PulseVision/0.2; +https://github.com/ManuDiat/pulse-vision)";
const TIMEOUT_MS = 7000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

type Page = { url: string; status: number; type: string; text: string };

/** GET d'une adresse publique, redirections suivies et vérifiées, corps tronqué à 2 Mo. */
export async function fetchPublic(raw: string): Promise<Page> {
  let url = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = await checkPublicUrl(url);
    if (problem) throw new Error(problem);
    const res = await fetch(url, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url).toString();
      await res.body?.cancel();
      continue;
    }
    return { url, status: res.status, type: res.headers.get("content-type") ?? "", text: await readCapped(res) };
  }
  throw new Error("Trop de redirections");
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(size, MAX_BYTES));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, all.length - at));
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export type FeedPreview = { title: string; items: string[] };

/** Reconnaît un flux RSS, Atom ou RDF et en tire le titre et les 3 derniers titres. Null si ce n'en est pas un. */
export function parseFeedPreview(text: string): FeedPreview | null {
  const head = text.slice(0, 3000);
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(head)) return null;
  const blocks = [...text.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  const items = blocks
    .map((b) => decode(b.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""))
    .filter(Boolean)
    .slice(0, 3);
  // Le titre du flux est le premier <title> placé avant le premier article
  const firstItem = text.search(/<(item|entry)[\s>]/i);
  const top = firstItem > 0 ? text.slice(0, firstItem) : text.slice(0, 5000);
  const title = decode(top.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  return { title, items };
}

/** Adresses de flux annoncées dans une page HTML (balises link rel="alternate"), en adresses absolues. */
export function feedLinks(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel\s*=\s*["']?[^"'>]*alternate/i.test(tag)) continue;
    if (!/type\s*=\s*["']?application\/(rss|atom|rdf)\+xml/i.test(tag)) continue;
    const href = tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try {
      const abs = new URL(decode(href), base).toString();
      if (!out.includes(abs)) out.push(abs);
    } catch {
      /* lien invalide ignoré */
    }
  }
  return out.slice(0, 4);
}

/** Cause lisible d'une erreur de collecte (le texte brut reste visible dans le panneau). */
export function explainError(err: string | null | undefined): string {
  const e = String(err ?? "");
  if (/REDDIT_CLIENT/.test(e)) return "Reddit en pause : pas d'accès à son API";
  if (/aucun post récupéré/i.test(e)) return "Aucun post récupéré, souvent passager";
  if (/\b403\b|forbidden|cloudflare|captcha/i.test(e)) return "Le site bloque les robots";
  if (/\b404\b|not found/i.test(e)) return "Flux introuvable : son adresse a peut-être changé";
  if (/\b(401|429)\b|rate|limit/i.test(e)) return "Le site limite les requêtes";
  if (/\b5\d\d\b/.test(e)) return "Le site est en panne de son côté";
  if (/timeout|timed out|aborted|ETIMEDOUT/i.test(e)) return "Le site ne répond pas à temps";
  if (/ENOTFOUND|getaddrinfo|introuvable/i.test(e)) return "Nom de domaine introuvable";
  if (/xml|parse|non-whitespace|feed|unexpected/i.test(e)) return "La page lue n'est pas un flux valide";
  if (/suspend|not exist|n'existe|protected|unavailable/i.test(e)) return "Compte suspendu, privé ou supprimé";
  return e.split(" (")[0].slice(0, 80) || "Erreur inconnue";
}

// ---------- Ajout guidé : reconnaître un lien, trouver un flux, proposer des réglages ----------

export type Kind = "rss" | "arxiv" | "hn" | "reddit" | "github" | "hf_models" | "hf_papers" | "x";

export type Candidate = {
  kind: Kind;
  url: string;
  name: string;
  preview: FeedPreview | null;
  /** Doublon : nom de la source déjà enregistrée avec ce type et cette adresse */
  existing: string | null;
};

export type Suggestion = { category: string | null; reliability: number; aiFilter: boolean };

const AI_WORDS =
  /\b(ai|ia|a\.i\.|llms?|gpt[\w-]*|chatgpt|openai|anthropic|claude|gemini|deepmind|llama|mistral|machine learning|deep learning|neural|intelligence artificielle|modèles? de langage|language models?|agents?|agentic|robots?|robotics|robotique|transformers?|diffusion|nvidia|copilot|hugging ?face)\b/i;

const CATEGORY_WORDS: Record<string, RegExp> = {
  robotique: /\b(robot\w*|humanoid\w*|drone\w*|embodied|autonom\w+ (car|vehicle)s?)\b/gi,
  recherche: /\b(paper|arxiv|research\w*|recherche|study|étude|benchmark\w*|dataset\w*|university|université)\b/gi,
  llm: /\b(llms?|gpt[\w-]*|claude|gemini|llama|mistral|qwen|deepseek|open[- ]weights?|reasoning|model\w*|modèles?)\b/gi,
  outils: /\b(launch\w*|lance\w*|tool\w*|outils?|app|apps|api|plugin\w*|feature\w*|release\w*|sdk|copilot|agents?)\b/gi,
  business: /\b(funding|raises?|levée|valuation|valorisation|acqui\w+|ipo|revenue|startup\w*|invest\w*|billion|milliards?)\b/gi,
  regulation: /\b(law|loi|regulat\w+|régulation|act|policy|politique|safety|sécurité|ethic\w*|éthique|copyright|lawsuit|procès|ban|eu)\b/gi,
};

export function suggest(texts: string[], kind: Kind, categories: string[]): Suggestion {
  const all = texts.join(" \n ");
  let best: string | null = null;
  let bestScore = 0;
  for (const [slug, re] of Object.entries(CATEGORY_WORDS)) {
    if (!categories.includes(slug)) continue;
    const n = all.match(re)?.length ?? 0;
    if (n > bestScore) {
      best = slug;
      bestScore = n;
    }
  }
  if (kind === "arxiv" && categories.includes("recherche")) best = "recherche";
  const items = texts.slice(1).filter(Boolean);
  // Média généraliste : moins de la moitié des derniers titres parlent d'IA
  const aiShare = items.length ? items.filter((t) => AI_WORDS.test(t)).length / items.length : 1;
  return {
    category: bestScore > 0 || kind === "arxiv" ? best : null,
    reliability: kind === "arxiv" ? 4 : 3,
    aiFilter: kind === "rss" && items.length >= 2 && aiShare < 0.5,
  };
}

export function slugHost(u: string): string {
  try {
    const h = new URL(u).hostname.replace(/^www\./, "");
    const base = h.split(".").slice(-2, -1)[0] ?? h;
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return "Nouvelle source";
  }
}

/** Reconnaît les liens qui ne sont pas des sites : comptes X, arXiv, GitHub, Hugging Face, Hacker News, Reddit. */
export function recognize(raw: string): Candidate | null {
  const s = raw.trim();
  const mk = (kind: Kind, url: string, name: string): Candidate => ({ kind, url, name, preview: null, existing: null });
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^@([A-Za-z0-9_]{1,15})$/)) || (m = s.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/i))) {
    if (!["home", "search", "explore", "i", "intent", "share"].includes(m[1].toLowerCase())) return mk("x", m[1], `X · ${m[1]}`);
  }
  if ((m = s.match(/^(cs|stat|eess|math|q-bio|physics)\.[A-Za-z]{2}$/i))) return mk("arxiv", m[0].replace(/^(\w+)\.(\w+)$/, (_, a, b) => `${a.toLowerCase()}.${b.toUpperCase()}`), `arXiv ${m[0]}`);
  if ((m = s.match(/arxiv\.org\/(?:list|archive)\/([a-z\-]+(?:\.[A-Za-z]{2})?)/i))) return mk("arxiv", m[1], `arXiv ${m[1]}`);
  if ((m = s.match(/github\.com\/topics\/([a-z0-9][a-z0-9\-]{0,49})/i))) return mk("github", m[1].toLowerCase(), `GitHub · ${m[1]}`);
  if (/huggingface\.co\/papers/i.test(s)) return mk("hf_papers", "daily", "Hugging Face · Daily Papers");
  if (/huggingface\.co\/models/i.test(s)) return mk("hf_models", "trending", "Hugging Face · modèles tendance");
  if (/news\.ycombinator\.com/i.test(s)) return mk("hn", /newest/i.test(s) ? "recent" : "front_page", "Hacker News");
  if ((m = s.match(/reddit\.com\/r\/([A-Za-z0-9_]{2,21})/i)) || (m = s.match(/^r\/([A-Za-z0-9_]{2,21})$/))) return mk("reddit", m[1], `r/${m[1]}`);
  return null;
}

/** Cherche les flux d'un site : la page elle-même, ses liens « alternate », puis les adresses habituelles. */
export async function discoverFeeds(start: string): Promise<{ feeds: { url: string; preview: FeedPreview }[]; reason?: string }> {
  let page;
  try {
    page = await fetchPublic(start);
  } catch (e) {
    return { feeds: [], reason: e instanceof Error && e.name === "TimeoutError" ? "Le site ne répond pas à temps." : `Site injoignable : ${(e as Error).message}.` };
  }
  if (page.status === 403 || page.status === 401 || page.status === 429) {
    return { feeds: [], reason: `Le site refuse les robots (erreur ${page.status}) : la collecte serait bloquée aussi.` };
  }
  if (page.status >= 400) return { feeds: [], reason: `Le site répond par une erreur ${page.status}.` };

  const direct = parseFeedPreview(page.text);
  if (direct) return { feeds: [{ url: page.url, preview: direct }] };

  const origin = new URL(page.url).origin;
  const announced = feedLinks(page.text, page.url);
  const guesses = ["/feed", "/rss.xml", "/feed.xml", "/atom.xml", "/rss", "/index.xml", "/blog/rss.xml", "/blog/feed"].map((p) => origin + p);
  const tried = new Set<string>();
  const test = async (u: string) => {
    if (tried.has(u)) return null;
    tried.add(u);
    try {
      const r = await fetchPublic(u);
      if (r.status >= 400) return null;
      const preview = parseFeedPreview(r.text);
      return preview ? { url: r.url, preview } : null;
    } catch {
      return null;
    }
  };
  let found = (await Promise.all(announced.map(test))).filter((f): f is NonNullable<typeof f> => !!f);
  if (!found.length) found = (await Promise.all(guesses.map(test))).filter((f): f is NonNullable<typeof f> => !!f);
  // Plusieurs adresses peuvent mener au même flux après redirection
  const seen = new Set<string>();
  const feeds = found.filter((f) => !seen.has(f.url) && seen.add(f.url)).slice(0, 4);
  return feeds.length ? { feeds } : { feeds: [], reason: "Aucun flux RSS trouvé sur ce site. Si tu connais l'adresse exacte du flux, colle-la directement." };
}

