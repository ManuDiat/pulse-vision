// Texte complet des articles : depuis le flux s'il est complet, sinon depuis la page de l'article
// (contenu principal extrait avec Readability, sans scripts ni menus). Le texte est une donnée :
// il sert à la notation, aux résumés et à la recherche, il n'est jamais exécuté ni affiché en HTML.
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { safeFetch } from "./http";

export const MAX_CHARS = 20_000;
/** En dessous, le texte du flux n'est qu'un chapeau : on va chercher la page. */
export const MIN_FEED_CHARS = 1500;
/** En dessous, l'extraction n'a rien trouvé d'utile (page vide, mur payant, consentement). */
const MIN_PAGE_CHARS = 500;

/** Pages qu'on ne lit pas : vidéos, PDF, dépôts, fiches de modèles, discussions, papiers arXiv. */
const SKIP_HOSTS = /(^|\.)(youtube\.com|youtu\.be|github\.com|huggingface\.co|arxiv\.org|news\.ycombinator\.com|reddit\.com|x\.com|twitter\.com|linkedin\.com)$/i;

/** Texte brut propre : paragraphes séparés par une ligne vide, espaces normalisés, longueur bornée. */
export function cleanText(s: string | null | undefined): string | null {
  if (!s) return null;
  const text = s
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
  return text ? text.slice(0, MAX_CHARS) : null;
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
  const { document } = parseHTML(html);
  // Readability a besoin de l'adresse pour résoudre les liens relatifs
  try {
    Object.defineProperty(document, "documentURI", { value: url });
  } catch {
    /* sans importance */
  }
  const article = new Readability(document as unknown as Document, { charThreshold: 300 }).parse();
  const text = htmlToText(article?.content ?? null) ?? cleanText(article?.textContent ?? null);
  return text && text.length >= MIN_PAGE_CHARS ? text : null;
}

export type TextResult =
  | { status: "ok"; text: string; source: "flux" | "page" }
  | { status: "vide" | "erreur" | "ignore"; error?: string };

/** Texte complet d'un article : celui du flux s'il est assez long, sinon celui de la page. */
export async function articleText(url: string, feedText?: string | null): Promise<TextResult> {
  const fromFeed = cleanText(feedText);
  if (fromFeed && fromFeed.length >= MIN_FEED_CHARS) return { status: "ok", text: fromFeed, source: "flux" };
  if (shouldSkip(url)) return { status: "ignore" };
  try {
    const res = await safeFetch(url, { headers: { Accept: "text/html,application/xhtml+xml" } });
    const type = res.headers.get("content-type") ?? "";
    if (type && !/html|xml/i.test(type)) return { status: "ignore" };
    const text = extractFromHtml(res.text, url);
    if (text) return { status: "ok", text, source: "page" };
    // Le flux avait au moins un début : mieux que rien
    return fromFeed ? { status: "ok", text: fromFeed, source: "flux" } : { status: "vide" };
  } catch (e) {
    if (fromFeed) return { status: "ok", text: fromFeed, source: "flux" };
    return { status: "erreur", error: e instanceof Error ? e.message : String(e) };
  }
}
