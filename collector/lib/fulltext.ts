// Texte complet des articles : depuis le flux s'il est complet, sinon depuis la page de l'article
// (contenu principal extrait avec Readability, sans scripts ni menus). Le texte est une donnée :
// il sert à la notation, aux résumés et à la recherche, il n'est jamais exécuté ni affiché en HTML.
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { safeFetch } from "./http";
import { articleBody } from "../../src/lib/article-quality";
import { mostlyNonLatin } from "../../src/lib/script";

export const MAX_CHARS = 12_000;
/** Au-delà, la page est coupée avant l'analyse (mémoire et temps bornés) */
const MAX_HTML_CHARS = 1_500_000;
/** Un chapeau de flux plus court n'est pas gardé comme texte */
const MIN_FALLBACK_CHARS = 300;
/** En dessous, le texte du flux n'est qu'un chapeau : on va chercher la page. */
export const MIN_FEED_CHARS = 1500;
/** En dessous, l'extraction n'a rien trouvé d'utile (page vide, mur payant, consentement). */
const MIN_PAGE_CHARS = 500;

/** Pages qu'on ne lit pas : vidéos, PDF, dépôts, fiches de modèles, discussions, papiers arXiv. */
const SKIP_HOSTS = /(^|\.)(youtube\.com|youtu\.be|github\.com|huggingface\.co|arxiv\.org|news\.ycombinator\.com|reddit\.com|x\.com|twitter\.com|linkedin\.com)$/i;

/**
 * Texte que la base accepte : sans caractère nul (PostgreSQL le refuse, l'article repartait en échec à chaque
 * collecte), borné, sans moitié d'emoji laissée par la coupe.
 */
export function storable(s: string, max = MAX_CHARS): string {
  return s.replace(/\u0000/g, "").slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
}

/** Texte brut propre : paragraphes séparés par une ligne vide, espaces normalisés, longueur bornée. */
export function cleanText(s: string | null | undefined): string | null {
  if (!s) return null;
  const text = s
    .replace(/[\r\u0000]/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
  return text ? storable(text) : null;
}

/** HTML → texte, en gardant les paragraphes. */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  for (const el of document.querySelectorAll("script, style, noscript, iframe, form, svg")) el.remove();
  for (const el of document.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, br, tr")) {
    el.after(document.createTextNode("\n\n"));
  }
  return cleanText(document.body?.textContent ?? "");
}

const MAX_LINK_HOSTS = 20;
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
/**
 * Sites cités par un texte HTML (liens du corps de l'article), sans le site de l'article lui-même.
 * On ne garde que le nom du site, pas l'adresse : de quoi savoir à quoi l'article renvoie, sans alourdir la base.
 */
export function linkHosts(html: string | null | undefined, pageUrl: string): string[] {
  if (!html) return [];
  let own: string;
  try {
    own = bare(new URL(pageUrl).hostname);
  } catch {
    return [];
  }
  const { document } = parseHTML(`<!doctype html><html><body>${html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html}</body></html>`);
  const out = new Set<string>();
  for (const a of document.querySelectorAll("a[href]")) {
    let h: string;
    try {
      const u = new URL(a.getAttribute("href") ?? "", pageUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      h = bare(u.hostname);
    } catch {
      continue;
    }
    // Le site lui-même et ses sous-domaines (newsletter, boutique) ne disent rien de ce que l'article cite
    if (!h.includes(".") || h === own || h.endsWith(`.${own}`) || own.endsWith(`.${h}`)) continue;
    out.add(h.slice(0, 120));
    if (out.size >= MAX_LINK_HOSTS) break;
  }
  return [...out];
}

export function shouldSkip(url: string): boolean {
  try {
    const u = new URL(url);
    return SKIP_HOSTS.test(u.hostname) || /\.(pdf|mp3|mp4|zip)$/i.test(u.pathname);
  } catch {
    return true;
  }
}

/** Contenu principal d'une page HTML, ou null. */
export function extractFromHtml(html: string, url: string): string | null {
  return extractPage(html, url).text;
}

/** Contenu principal d'une page HTML (ou null) et sites cités dans ce contenu */
export function extractPage(html: string, url: string): { text: string | null; hosts: string[] } {
  const { document } = parseHTML(html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html);
  // Readability a besoin de l'adresse pour résoudre les liens relatifs
  try {
    Object.defineProperty(document, "documentURI", { value: url });
  } catch {
    /* sans importance */
  }
  const article = new Readability(document as unknown as Document, {
    charThreshold: 300,
  }).parse();
  const raw = htmlToText(article?.content ?? null) ?? cleanText(article?.textContent ?? null);
  // Seulement le corps de l'article : rien si la page n'a rendu que ses menus ou un mur payant
  // (pas pour les écritures sans espaces, chinois, japonais…, où l'on ne sait pas compter les mots)
  const body = raw && mostlyNonLatin(raw) ? null : articleBody(raw);
  const text = !body ? raw : body.ok ? cleanText(body.paragraphs.join("\n\n")) : null;
  return {
    text: text && text.length >= MIN_PAGE_CHARS ? text : null,
    hosts: linkHosts(article?.content ?? null, url),
  };
}

export type TextResult = { status: "ok"; text: string; source: "flux" | "page"; hosts?: string[] } | { status: "vide" | "erreur" | "ignore"; error?: string; hosts?: string[] };

/**
 * Texte complet d'un article : celui du flux s'il est assez long, sinon celui de la page.
 * hosts : sites cités dans le contenu retenu (feedHosts pour le contenu du flux).
 */
export async function articleText(url: string, feedText?: string | null, feedHosts: string[] = []): Promise<TextResult> {
  const r = await articleTextOnly(url, feedText);
  return r.hosts ? r : { ...r, hosts: feedHosts };
}

async function articleTextOnly(url: string, feedText?: string | null): Promise<TextResult> {
  const fromFeed = cleanText(feedText);
  if (fromFeed && fromFeed.length >= MIN_FEED_CHARS) return { status: "ok", text: fromFeed, source: "flux" };
  // À défaut de mieux, le début donné par le flux, s'il dit quelque chose
  const fallback: TextResult | null = fromFeed && fromFeed.length >= MIN_FALLBACK_CHARS ? { status: "ok", text: fromFeed, source: "flux" } : null;
  if (shouldSkip(url)) return fallback ?? { status: "ignore" };
  try {
    const res = await safeFetch(url, {
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
    const type = res.headers.get("content-type") ?? "";
    if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) return fallback ?? { status: "ignore" };
    const { text, hosts } = extractPage(res.text, url);
    // Le texte de la page, sauf s'il est plus court que celui du flux (page de blocage, consentement)
    if (text && (!fallback || text.length >= (fromFeed?.length ?? 0))) return { status: "ok", text, source: "page", hosts };
    return fallback ?? { status: "vide" };
  } catch (e) {
    return (
      fallback ?? {
        status: "erreur",
        error: e instanceof Error ? e.message : String(e),
      }
    );
  }
}
