import "server-only";
import { cookies } from "next/headers";
import { AUTH_COOKIE, verifySession } from "./auth";

/** À appeler au début de chaque action serveur et page : les actions sont des points d'entrée publics. */
export async function requireAuth(): Promise<void> {
  const token = (await cookies()).get(AUTH_COOKIE)?.value;
  if (!(await verifySession(token))) throw new Error("Non autorisé");
}
