import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { cachedRpc } from "@/lib/cached";
import { ACCUEIL_SIGNALS, signalArgs } from "@/lib/signals";

export const dynamic = "force-dynamic";

/**
 * Garde chaud (vitesse du site, 01/12) : appelé toutes les 4 minutes par l'onglet ouvert (src/components/KeepWarm.tsx).
 * 1. garde le serveur Vercel éveillé : sans visite, il s'endort et la page suivante attend son réveil (≈ 1 à 3 s) ;
 * 2. garde à jour les calculs lents mis en mémoire (« Ça monte », signaux précoces de l'Accueil) : lus en mémoire
 *    quand ils sont frais, recalculés en arrière-plan sinon. Aucune IA.
 */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  await Promise.all([cachedRpc("news_rising"), cachedRpc("early_signals", signalArgs(ACCUEIL_SIGNALS.hours, ACCUEIL_SIGNALS), { long: true })]);
  return new NextResponse(null, { status: 204 });
}
