import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { cachedRpc } from "@/lib/cached";
import { ACCUEIL_SIGNALS, signalArgs } from "@/lib/signals";
import { rankedWindow } from "@/lib/ranked-window";

/** Périodes par défaut gardées prêtes : Briefing et Accueil (24 h), Fil (6 h) */
const WARM_HOURS = [24, 6];

export const dynamic = "force-dynamic";

/**
 * Garde chaud (vitesse du site, 01/12) : appelé toutes les 4 minutes par l'onglet ouvert (src/components/KeepWarm.tsx).
 * 1. garde le serveur Vercel éveillé : sans visite, il s'endort et la page suivante attend son réveil (≈ 1 à 3 s) ;
 * 2. garde à jour les calculs lents mis en mémoire (« Ça monte », signaux précoces de l'Accueil) : lus en mémoire
 *    quand ils sont frais, recalculés en arrière-plan sinon. Aucune IA.
 * 3. garde prêt le classement des périodes par défaut (src/lib/ranked-window.ts, 03/12).
 */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  await Promise.all([
    cachedRpc("news_rising"),
    cachedRpc("early_signals", signalArgs(ACCUEIL_SIGNALS.hours, ACCUEIL_SIGNALS), { long: true }),
    ...WARM_HOURS.map((hours) => rankedWindow({ hours })),
  ]);
  return new NextResponse(null, { status: 204 });
}
