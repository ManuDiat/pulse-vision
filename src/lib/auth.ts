export const AUTH_COOKIE = "pv_auth";

/** Jeton attendu dans le cookie : empreinte du mot de passe + secret (fonctionne en Edge). */
export async function expectedToken(): Promise<string> {
  const pwd = process.env.SITE_PASSWORD ?? "";
  const secret = process.env.AUTH_SECRET ?? "";
  const bytes = new TextEncoder().encode(`${pwd}:${secret}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
