import "server-only";
import http from "node:http";
import https from "node:https";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { checkPublicUrl, isPrivateIp } from "./url";

/**
 * Lecture rapide d'un site ou d'un flux depuis les Réglages : reconnaît le type de source
 * à partir d'un lien collé, trouve le flux RSS d'un site et donne un aperçu des derniers titres.
 * Requêtes bornées (durée, taille, redirections vérifiées une à une) : seule la collecte lit vraiment les flux.
 */

const UA = "Mozilla/5.0 (compatible; PulseVision/0.2; +https://github.com/ManuDiat/pulse-vision)";
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
/** Durée maximale d'une recherche complète (page, liens annoncés, adresses usuelles) */
export const DISCOVERY_MS = 15_000;

type Page = { url: string; status: number; type: string; text: string };

/**
 * Résolution DNS filtrée au moment même de la connexion : la requête part vers l'adresse vérifiée,
 * ce qui empêche un nom de domaine de pointer vers le réseau interne entre le contrôle et la connexion.
 */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      return callback(Object.assign(new Error("Adresse privée refusée"), { code: "EPRIVATE" }), "", 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

function timeoutError() {
  return Object.assign(new Error("Le site ne répond pas à temps"), { name: "TimeoutError" });
}

/** Un GET sans suivre les redirections, borné en temps et en taille. */
function getOnce(url: URL, deadline: number): Promise<{ status: number; location: string | null; type: string; text: string }> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(timeoutError());
    const mod = url.protocol === "https:" ? https : http;
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = mod.request(
      url,
      {
        method: "GET",
        lookup: safeLookup,
        headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () =>
          done(() =>
            resolve({
              status: res.statusCode ?? 0,
              location: typeof res.headers.location === "string" ? res.headers.location : null,
              type: String(res.headers["content-type"] ?? ""),
              text: Buffer.concat(chunks).subarray(0, MAX_BYTES).toString("utf8"),
            }),
          );
        // Une redirection n'a pas besoin de son corps
        if ((res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400) {
          res.resume();
          return finish();
        }
        res.on("data", (c: Buffer) => {
          size += c.length;
          chunks.push(c);
          if (size >= MAX_BYTES) {
            finish();
            res.destroy();
          }
        });
        res.on("end", finish);
        res.on("error", (e) => done(() => reject(e)));
      },
    );
    const timer = setTimeout(() => {
      done(() => reject(timeoutError()));
      req.destroy();
    }, remaining);
    req.on("error", (e) => done(() => reject(e)));
    req.end();
  });
}

/** GET d'une adresse publique : chaque saut de redirection est revérifié, le tout tient dans le délai donné. */
export async function fetchPublic(raw: string, deadline = Date.now() + 8000): Promise<Page> {
  let url = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = await checkPublicUrl(url);
    if (problem) throw new Error(problem);
    const res = await getOnce(new URL(url), deadline);
    if (res.status >= 300 && res.status < 400 && res.location) {
      url = new URL(res.location, url).toString();
      continue;
    }
    return { url, status: res.status, type: res.type, text: res.text };
  }
  throw new Error("Trop de redirections");
}

/** Point de code valide, sinon caractère de remplacement (une entité hors plage ne doit pas tout faire échouer). */
function cp(n: number): string {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "\uFFFD";
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d{1,8});/g, (_, n) => cp(Number(n)))
    .replace(/&#x([0-9a-f]{1,8});/gi, (_, n) => cp(parseInt(n, 16)))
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
  // L'élément racine doit être celui d'un flux (une page HTML qui contient « <feed> » ne compte pas)
  const head = text
    .slice(0, 5000)
    .replace(/^\uFEFF/, "")
    .replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/gi, "")
    .trimStart();
  if (!/^<(rss|feed|rdf:RDF)[\s>]/i.test(head)) return null;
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
      if (out.length >= 4) break;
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

export const CATEGORY_WORDS: Record<string, RegExp> = {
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
    category: bestScore >= 2 || kind === "arxiv" ? best : null,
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
  // Formes courtes : @compte, catégorie arXiv, r/subreddit
  if ((m = s.match(/^@([A-Za-z0-9_]{1,15})$/))) return mk("x", m[1], `X · ${m[1]}`);
  if ((m = s.match(/^(cs|stat|eess|math|q-bio|physics)\.([A-Za-z]{2})$/i))) {
    const cat = `${m[1].toLowerCase()}.${m[2].toUpperCase()}`;
    return mk("arxiv", cat, `arXiv ${cat}`);
  }
  if ((m = s.match(/^r\/([A-Za-z0-9_]{2,21})$/))) return mk("reddit", m[1], `r/${m[1]}`);

  // Liens : on compare le nom de domaine exact avant de lire le chemin
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|mobile|m|old)\./, "");
  const path = u.pathname;
  if (host === "x.com" || host === "twitter.com") {
    m = path.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (m && !["home", "search", "explore", "i", "intent", "share", "login"].includes(m[1].toLowerCase())) return mk("x", m[1], `X · ${m[1]}`);
    return null;
  }
  if (host === "arxiv.org" && (m = path.match(/^\/(?:list|archive)\/([a-z-]+(?:\.[A-Za-z]{2})?)/i))) return mk("arxiv", m[1], `arXiv ${m[1]}`);
  if (host === "github.com" && (m = path.match(/^\/topics\/([a-z0-9][a-z0-9-]{0,49})\/?$/i))) return mk("github", m[1].toLowerCase(), `GitHub · ${m[1]}`);
  if (host === "huggingface.co" && /^\/papers\/?$/.test(path)) return mk("hf_papers", "daily", "Hugging Face · Daily Papers");
  if (host === "huggingface.co" && /^\/models\/?$/.test(path)) return mk("hf_models", "trending", "Hugging Face · modèles tendance");
  if (host === "news.ycombinator.com") return mk("hn", /^\/newest/.test(path) ? "recent" : "front_page", "Hacker News");
  if (host === "reddit.com" && (m = path.match(/^\/r\/([A-Za-z0-9_]{2,21})/))) return mk("reddit", m[1], `r/${m[1]}`);
  return null;
}

/** Cherche les flux d'un site : la page elle-même, ses liens « alternate », puis les adresses habituelles. */
export async function discoverFeeds(start: string): Promise<{ feeds: { url: string; preview: FeedPreview }[]; reason?: string }> {
  const deadline = Date.now() + DISCOVERY_MS;
  let page;
  try {
    page = await fetchPublic(start, deadline);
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
      const r = await fetchPublic(u, deadline);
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

