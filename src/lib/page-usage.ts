/**
 * Usage des pages : forme d'un envoi, partagée par le navigateur (PageUsage) et l'API (/api/usage-page).
 * Aucune IA : une page, une précision, des secondes actives et un défilement.
 */
export type PageUsageSend = { page: string; detail: string; visit: boolean; seconds: number; scroll: number; deep: boolean };

export const PAGE_RE = /^[a-z0-9/_-]{1,60}$/;
export const DETAIL_RE = /^[a-z0-9:_-]{0,60}$/;
/** Un envoi ne compte jamais plus de 30 minutes (aussi borné en base) */
export const MAX_SECONDS = 1800;

const clean = (s: string | null, max = 50) => (s ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, max);

/** Page vue : premier niveau de l'adresse (deux pour /archives/jour…), « briefing » pour l'accueil « / » */
export function pageKey(pathname: string): string {
  const parts = pathname.toLowerCase().split("/").filter(Boolean).map((p) => clean(p, 30)).filter(Boolean);
  if (!parts.length) return "briefing";
  return parts.slice(0, 2).join("/");
}

/**
 * Précision qui change le contenu de la page : la vue ouverte, le sujet, le thème ou l'onglet du Fil,
 * l'onglet des Réglages, le filtre des Archives. Le reste de l'adresse (période, tri, page…) n'est pas gardé.
 */
export function pageDetail(pathname: string, search: URLSearchParams): string {
  const page = pageKey(pathname);
  if (page === "vues") return clean(search.get("v"), 40);
  if (page === "fil") {
    if (search.get("sujet")) return `sujet:${clean(search.get("sujet"))}`;
    if (search.get("cat")) return `cat:${clean(search.get("cat"))}`;
    if (search.get("vue") === "tweets" || search.get("origine") === "x") return "tweets";
    return "";
  }
  if (page === "reglages") return clean(search.get("onglet"), 30);
  if (page === "archives") return search.get("avis") ? `avis:${clean(search.get("avis"), 30)}` : "";
  return "";
}

export function isPageUsageSend(e: unknown): e is PageUsageSend {
  if (!e || typeof e !== "object") return false;
  const r = e as Record<string, unknown>;
  return (
    typeof r.page === "string" && PAGE_RE.test(r.page) &&
    typeof r.detail === "string" && DETAIL_RE.test(r.detail) &&
    typeof r.visit === "boolean" && typeof r.deep === "boolean" &&
    typeof r.seconds === "number" && Number.isInteger(r.seconds) && r.seconds >= 0 && r.seconds <= MAX_SECONDS &&
    typeof r.scroll === "number" && Number.isInteger(r.scroll) && r.scroll >= 0 && r.scroll <= 100 &&
    (r.visit || r.seconds > 0 || r.scroll > 0 || r.deep)
  );
}
