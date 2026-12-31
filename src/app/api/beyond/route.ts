import { NextResponse, type NextRequest } from "next/server";
import { checkReadKey } from "@/lib/read-key";
import { getBeyondFeed } from "@/lib/beyond";
import { httpsSite, toJsonl } from "@/lib/beyond-format";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Les cartes du Briefing pour Beyond : lecture seule, protégée par sa propre clé (src/lib/read-key.ts), pas par la session.
 * La clé est vérifiée avant toute lecture en base. 401 : clé absente, fausse ou non configurée ; 503 : lecture ratée ou aucune news,
 * réessayer plus tard et garder le fichier précédent.
 */
export async function GET(req: NextRequest) {
  if (!(await checkReadKey(req.headers.get("authorization"), process.env.BEYOND_READ_KEY)))
    return NextResponse.json({ erreur: "Accès refusé" }, { status: 401, headers: NO_STORE });
  try {
    // Adresse publique du site, donnée par Vercel ; l'hôte de la requête ne sert qu'en local
    const feed = await getBeyondFeed(httpsSite(process.env.VERCEL_PROJECT_PRODUCTION_URL || req.nextUrl.origin));
    // Aucune news : Beyond garde son fichier précédent plutôt que de vider ses écrans
    if (!feed.news.length) throw new Error("aucune news");
    return new NextResponse(toJsonl(feed), { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8" } });
  } catch (e) {
    console.error("beyond", e instanceof Error ? e.message : e);
    return NextResponse.json({ erreur: "Lecture momentanément impossible" }, { status: 503, headers: { ...NO_STORE, "Retry-After": "120" } });
  }
}
