import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Lien affichable : uniquement http(s), sinon null. */
export function safeHref(u: string | null | undefined): string | undefined {
  return u && /^https?:\/\//i.test(u) ? u : undefined;
}

export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateIp(v6.slice(7));
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

/** Refuse les URLs non http(s) ou qui pointent vers une adresse privée. */
export async function checkPublicUrl(raw: string): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "URL invalide";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "Seules les URLs http(s) sont acceptées";
  if (u.username || u.password) return "Pas d'identifiants dans l'URL";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) return "Hôte refusé";
  try {
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (addrs.some((a) => isPrivateIp(a.address))) return "Adresse privée refusée";
  } catch {
    return "Nom de domaine introuvable";
  }
  return null;
}
