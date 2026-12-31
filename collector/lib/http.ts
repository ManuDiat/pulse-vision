// Requêtes HTTP sûres : uniquement http(s) vers des adresses publiques,
// redirections contrôlées, taille limitée, reprises sur 429/5xx, cadence par domaine.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const UA = "Mozilla/5.0 (compatible; PulseVision/0.2; +https://github.com/ManuDiat/pulse-vision)";
const MAX_BYTES = 5 * 1024 * 1024;
// Flux complets plus lourds que la limite commune : METR publie tous ses billets en entier (6,6 Mo le 31/12)
const MAX_BYTES_HOST: Record<string, number> = { "metr.org": 15 * 1024 * 1024 };
const MAX_REDIRECTS = 3;
const MAX_RETRIES = 2;
const TIMEOUT_MS = 20_000;

// Délai minimal entre deux requêtes vers le même domaine
// FxTwitter se bride si on enchaîne (testé le 2026-11-27) ; X en lecture invité : une requête par seconde au plus
const MIN_GAP_MS: Record<string, number> = {
  "export.arxiv.org": 3100,
  "oauth.reddit.com": 1100,
  "api.fxtwitter.com": 2500,
  "api.x.com": 1200,
};
const DEFAULT_GAP_MS = 300;
const lastHit = new Map<string, number>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateIp(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") ||
    v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb");
}

/** Vérifie qu'une URL est http(s) et pointe vers une adresse publique. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`URL invalide : ${raw}`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`protocole refusé : ${u.protocol}`);
  if (u.username || u.password) throw new Error("identifiants dans l'URL refusés");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new Error(`hôte refusé : ${host}`);
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error(`adresse privée refusée : ${host}`);
  }
  return u;
}

// File d'attente par domaine : fonctionne aussi quand plusieurs sources sont lues en parallèle
const hostQueue = new Map<string, Promise<void>>();
function throttle(host: string): Promise<void> {
  const gap = MIN_GAP_MS[host] ?? DEFAULT_GAP_MS;
  const prev = hostQueue.get(host) ?? Promise.resolve();
  const next = prev.then(async () => {
    const wait = (lastHit.get(host) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastHit.set(host, Date.now());
  });
  hostQueue.set(host, next);
  return next;
}

export async function readCapped(res: Response, host = ""): Promise<string> {
  const max = Object.hasOwn(MAX_BYTES_HOST, host) ? MAX_BYTES_HOST[host] : MAX_BYTES;
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > max) throw new Error(`réponse trop grosse (${len} octets)`);
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new Error(`réponse trop grosse (> ${max / 1024 ** 2} Mo)`);
    }
    chunks.push(value);
  }
  return decodeBody(Buffer.concat(chunks), res.headers.get("content-type"));
}

/**
 * Décode selon le jeu de caractères annoncé (en-tête HTTP, sinon déclaration XML ou balise meta) :
 * des flux allemands, japonais ou coréens sont encore en ISO-8859-1, Shift_JIS, EUC-KR… UTF-8 par défaut.
 */
export function decodeBody(buf: Buffer, contentType: string | null): string {
  const head = buf.subarray(0, 1024).toString("latin1");
  const label =
    contentType?.match(/charset=["']?([\w.:-]+)/i)?.[1] ??
    head.match(/<\?xml[^>]*encoding=["']([\w.:-]+)["']/i)?.[1] ??
    head.match(/<meta[^>]+charset=["']?([\w.:-]+)/i)?.[1];
  if (label && !/^utf-?8$/i.test(label)) {
    try {
      return new TextDecoder(label.toLowerCase()).decode(buf);
    } catch {
      // Jeu de caractères inconnu : on garde l'UTF-8
    }
  }
  return buf.toString("utf8");
}

/**
 * Texte reçu d'un site, avant un journal public : on ne garde que des mots simples (lettres, 19 au plus) ;
 * tout ce qui porte un chiffre ou un signe (adresse IP, jeton, lien) devient « … ». 80 caractères au plus.
 */
export const plainWords = (t: unknown): string =>
  String(t ?? "")
    .slice(0, 500)
    .split(/\s+/)
    .map((w) => (/^["'(]?\p{L}{1,19}(['’-]\p{L}{1,19})?["')]?[.,:;!?]*$/u.test(w) ? w : w && "…"))
    .join(" ")
    .replace(/…( …)+/g, "…")
    .trim()
    .slice(0, 80);
/** Code et message d'une erreur JSON, prêts pour un journal public */
export const plainError = (code: unknown, message: unknown): string =>
  `${Number.isInteger(code) && Number(code) < 100_000 ? `${code} ` : ""}${plainWords(message)}`.trim();

/**
 * Raison d'un refus (4xx/5xx), en une ligne courte pour le journal : code et message d'une réponse JSON,
 * sinon titre de la page, sinon type et taille. Texte filtré par plainWords.
 */
export function refusalReason(body: string, headers: Headers): string {
  let why = "";
  try {
    const j = JSON.parse(body) as { errors?: { code?: unknown; message?: unknown }[]; detail?: unknown; title?: unknown } | null;
    const e = j?.errors?.[0];
    why = plainError(e?.code, e?.message ?? j?.detail ?? j?.title);
  } catch {
    why = plainWords(body.match(/<title[^>]*>([^<]*)/i)?.[1]);
  }
  if (!why) {
    const type = headers.get("content-type")?.split(";")[0].trim() ?? "";
    why = body.trim() ? `${/^[a-z]{1,15}\/[a-z+.-]{1,30}$/.test(type) ? type : "type inconnu"}, ${body.length} caractères` : "réponse vide";
  }
  const hint = (h: string, ok: RegExp) => (ok.test(headers.get(h) ?? "") ? [`${h}=${headers.get(h)}`] : []);
  return [why, ...hint("cf-mitigated", /^[a-z]{1,15}$/), ...hint("x-rate-limit-remaining", /^\d{1,6}$/), ...hint("retry-after", /^\d{1,6}$/)].join(" ; ");
}

export type FetchResult = { status: number; text: string; headers: Headers };

/** GET (ou POST) sûr. Renvoie aussi les 304 (requêtes conditionnelles). */
export async function safeFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; retries?: number; reason?: boolean } = {},
): Promise<FetchResult> {
  let current = url;
  for (let redirects = 0; ; redirects++) {
    const u = await assertPublicUrl(current);
    let attempt = 0;
    let res: Response;
    for (;;) {
      await throttle(u.hostname);
      res = await fetch(u, {
        method: init.method ?? "GET",
        headers: { "User-Agent": UA, ...init.headers },
        body: init.body,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < (init.retries ?? MAX_RETRIES)) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 30_000) : 2000 * 2 ** attempt;
        await res.body?.cancel();
        await sleep(delay);
        attempt++;
        continue;
      }
      break;
    }
    if (res.status >= 300 && res.status < 400 && res.status !== 304) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new Error(`redirection sans destination (HTTP ${res.status})`);
      if (redirects >= MAX_REDIRECTS) throw new Error("trop de redirections");
      current = new URL(loc, u).toString();
      continue;
    }
    if (res.status === 304) return { status: 304, text: "", headers: res.headers };
    if (!res.ok) {
      // reason : garde aussi la raison donnée par le site (lecture de X), sans jamais masquer le refus lui-même
      const why = init.reason ? await readCapped(res, u.hostname).then((t) => ` (${refusalReason(t, res.headers)})`).catch(() => "") : "";
      await res.body?.cancel().catch(() => {}); // sans effet si la réponse est déjà lue
      throw new Error(`HTTP ${res.status} sur ${u.hostname}${u.pathname}${why}`);
    }
    return { status: res.status, text: await readCapped(res, u.hostname), headers: res.headers };
  }
}

export async function getJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const r = await safeFetch(url, { headers: { Accept: "application/json", ...headers } });
  try {
    return JSON.parse(r.text) as T;
  } catch {
    throw new Error(`réponse non JSON de ${new URL(url).hostname}`);
  }
}
