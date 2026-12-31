import { safeEqual } from "@/lib/auth";

/** Adresse de lecture de Beyond : la seule que le middleware laisse passer sans session (elle vérifie sa propre clé) */
export const BEYOND_PATH = "/api/beyond";
export const READ_KEY_MIN = 32;

const sha256 = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Clé réservée à la lecture des cartes du Briefing (BEYOND_READ_KEY, posée dans Vercel par Emmanuel), envoyée dans l'en-tête
 * « Authorization: Bearer … ». Jamais dans l'adresse : elle finirait dans les journaux.
 * Sans clé configurée, ou trop courte, tout est refusé. Elle n'ouvre aucune session.
 */
export async function checkReadKey(authorization: string | null, expected: string | undefined): Promise<boolean> {
  const key = expected?.trim() ?? "";
  if (key.length < READ_KEY_MIN) return false;
  const sent = authorization?.match(/^Bearer +(\S+)$/i)?.[1];
  if (!sent) return false;
  // On compare des empreintes, pour ne pas révéler la longueur de la clé
  return safeEqual(await sha256(sent), await sha256(key));
}
