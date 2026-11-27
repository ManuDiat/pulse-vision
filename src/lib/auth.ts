// Session signée et expirante, compatible Edge (middleware) et Node (actions).
// Changer AUTH_SECRET ou SITE_PASSWORD révoque toutes les sessions.
export const AUTH_COOKIE = "pv_session";
export const SESSION_DAYS = 30;

function config() {
  const pwd = process.env.SITE_PASSWORD;
  const secret = process.env.AUTH_SECRET;
  if (!pwd || pwd.length < 8) throw new Error("SITE_PASSWORD manquant ou trop court (8 caractères minimum).");
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET manquant ou trop court (32 caractères minimum).");
  return { pwd, secret };
}

const enc = new TextEncoder();

async function hmacHex(key: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparaison en temps constant. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function checkPassword(candidate: string): Promise<boolean> {
  const { pwd, secret } = config();
  // On compare des empreintes pour ne pas révéler la longueur du mot de passe
  return safeEqual(await hmacHex(secret, candidate), await hmacHex(secret, pwd));
}

export async function createSession(): Promise<string> {
  const { pwd, secret } = config();
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  return `${exp}.${await hmacHex(secret, `${exp}:${pwd}`)}`;
}

export async function verifySession(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const { pwd, secret } = config();
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || !sig || exp < Date.now() / 1000) return false;
  return safeEqual(sig, await hmacHex(secret, `${exp}:${pwd}`));
}
