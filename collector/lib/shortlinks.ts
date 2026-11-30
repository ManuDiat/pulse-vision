// Liens courts des posts X (ft.trib.al, spr.ly, thein.fo, t.co…) : suivis jusqu'à l'article,
// pour que la comparaison par lien retrouve la news déjà en base.
// Seuls les domaines raccourcisseurs listés ici sont appelés : on s'arrête dès qu'on les quitte,
// sans jamais appeler le site de destination. Un passage garde ses résolutions en mémoire.
import { assertPublicUrl, UA } from "./http";
import { TRACKING_PARAMS } from "./text";

/** Domaines raccourcisseurs (sous-domaines compris : ft.trib.al, econ.trib.al…) */
export const SHORTENER_HOSTS = new Set([
  "t.co", "bit.ly", "bitly.com", "buff.ly", "ow.ly", "dlvr.it", "lnkd.in", "tinyurl.com", "goo.gl", "shorturl.at",
  "rebrand.ly", "is.gd", "tiny.cc", "trib.al", "spr.ly", "thein.fo", "cnb.cx", "nvda.ws", "bloom.bg", "reut.rs",
  "nyti.ms", "wapo.st", "on.ft.com", "econ.st", "cnn.it", "hubs.ly", "hubs.la", "aka.ms", "msft.it", "apple.co",
  "amzn.to", "ift.tt", "zpr.io", "mntd.fr", "lemde.fr", "f24.my", "l.numerama.com", "bbc.in", "glo.bo",
  "nbcnews.to", "politi.co", "axios.link", "tcrn.ch", "engt.co", "vrge.co",
]);

const MAX_HOPS = 5;
const TIMEOUT_MS = 5_000;
/** Garde-fou : au plus tant de liens résolus par passage (au-delà, le lien court est gardé tel quel) */
const MAX_PER_RUN = 600;

const hostOf = (raw: string): string | null => {
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

/** Lien d'un domaine raccourcisseur de la liste (ou d'un de ses sous-domaines) */
export function isShortener(raw: string): boolean {
  const h = hostOf(raw);
  if (!h) return false;
  for (let d = h; d.includes("."); d = d.slice(d.indexOf(".") + 1)) if (SHORTENER_HOSTS.has(d)) return true;
  return false;
}

/** Lien vers X lui-même (post, profil, image) : jamais un article */
export const isXHost = (raw: string): boolean => /(^|\.)(x\.com|twitter\.com|twimg\.com)$/i.test(hostOf(raw) ?? "");

/** Page d'accueil (chemin vide ou « / ») : ne sert jamais à rattacher un post à une news */
export function isHomepage(raw: string): boolean {
  try {
    return new URL(raw).pathname.replace(/\/+$/, "") === "";
  } catch {
    return true;
  }
}

/** URL finale propre : sans ancre ni paramètres de suivi (utm_…), www. retiré */
export function cleanUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return raw;
  }
}

/** Destination d'une page de redirection en HTML (t.co renvoie parfois une balise meta refresh) */
export function htmlRedirect(html: string): string | null {
  const meta = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*?url=([^"'>\s]+)/i);
  if (meta) return meta[1].replace(/&amp;/g, "&");
  const js = html.match(/location\.(?:replace\(|href\s*=)\s*["'](https?:[^"']+)["']/i);
  return js ? js[1].replace(/\\\//g, "/") : null;
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Un saut : HEAD, puis GET si HEAD ne donne pas de redirection. Renvoie l'adresse suivante, ou null. */
async function hop(url: string, fetcher: Fetcher, checkHost: boolean): Promise<string | null> {
  const u = checkHost ? await assertPublicUrl(url) : new URL(url);
  for (const method of ["HEAD", "GET"] as const) {
    let res: Response;
    try {
      res = await fetcher(u.toString(), {
        method,
        redirect: "manual",
        headers: { "User-Agent": UA, Accept: "text/html,*/*" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (method === "GET") return null;
      continue;
    }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel().catch(() => {});
      return new URL(loc, u).toString();
    }
    if (method === "GET" && res.ok) {
      const html = (await res.text().catch(() => "")).slice(0, 64_000);
      const next = htmlRedirect(html);
      return next ? new URL(next, u).toString() : null;
    }
    await res.body?.cancel().catch(() => {});
  }
  return null;
}

/**
 * Suit un lien court jusqu'à sa destination (5 sauts au plus, 5 s par requête). null : pas résolu.
 * On s'arrête dès que l'adresse quitte les raccourcisseurs : le site de destination n'est jamais appelé.
 */
export async function followShortLink(url: string, fetcher?: Fetcher): Promise<string | null> {
  let cur = url;
  for (let i = 0; i <= MAX_HOPS; i++) {
    if (!isShortener(cur)) return cur;
    if (i === MAX_HOPS) return null;
    // Vérification des adresses (pas de réseau privé) seulement avec le vrai fetch : les tests passent le leur
    const next = await hop(cur, fetcher ?? fetch, !fetcher).catch(() => null);
    if (!next || next === cur) return null;
    cur = next;
  }
  return null;
}

const cache = new Map<string, Promise<string | null>>();
/** Liens courts résolus pendant ce passage (pour le journal) */
export const shortLinkStats = () => ({ liens_courts: cache.size });

/** Lien court résolu (cache du passage) ; tout autre lien est rendu tel quel, sans aucun appel */
export function resolveLink(url: string, fetcher?: Fetcher): Promise<string | null> {
  if (!isShortener(url)) return Promise.resolve(url);
  const key = url.trim();
  let p = cache.get(key);
  if (!p) {
    if (cache.size >= MAX_PER_RUN) return Promise.resolve(null);
    p = followShortLink(key, fetcher);
    cache.set(key, p);
  }
  return p;
}

/**
 * Liens d'un post après résolution : destination propre si le lien court se résout, lien court gardé sinon
 * (il sera réessayé au rattachement après coup) ; liens vers X retirés ; sans doublon.
 */
export async function resolveLinks(links: string[], fetcher?: Fetcher): Promise<string[]> {
  const out = new Set<string>();
  for (const l of links) {
    const r = await resolveLink(l, fetcher);
    const final = r ? cleanUrl(r) : l;
    if (isXHost(final)) continue;
    out.add(final);
  }
  return [...out];
}

/** Liens utilisables pour rattacher un post à une news : ni page d'accueil, ni X, ni lien court non résolu */
export const matchableLinks = (links: string[]): string[] => links.filter((l) => !isHomepage(l) && !isXHost(l) && !isShortener(l));
