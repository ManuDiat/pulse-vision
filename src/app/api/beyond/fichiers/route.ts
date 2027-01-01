import { NextResponse, type NextRequest } from "next/server";
import { checkReadKey } from "@/lib/read-key";
import { getFichiers2D, toLignes } from "@/lib/beyond-fil";
import { httpsSite } from "@/lib/beyond-format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Les fichiers du Briefing et du Fil pour Beyond 2D : même clé que /api/beyond, vérifiée avant toute lecture en base.
 * `connus` : les fichiers de détails que le PC a déjà, « tranche-lot:empreinte » séparés par des virgules ; ils ne sont pas renvoyés.
 * 401 : clé refusée ; 503 : lecture ratée, garder les fichiers précédents.
 */
export async function GET(req: NextRequest) {
  if (!(await checkReadKey(req.headers.get("authorization"), process.env.BEYOND_READ_KEY)))
    return NextResponse.json({ erreur: "Accès refusé" }, { status: 401, headers: NO_STORE });
  try {
    const connus = new Map([...(req.nextUrl.searchParams.get("connus") ?? "").slice(0, 4000).matchAll(/(\d{4}-\d\d-\d\d-\d\d-[1-6]):([0-9a-f]{16})/g)].map((m) => [`details-${m[1]}.json`, m[2]]));
    const fichiers = await getFichiers2D(httpsSite(process.env.VERCEL_PROJECT_PRODUCTION_URL || req.nextUrl.origin), connus);
    return new NextResponse(toLignes(fichiers), { headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
  } catch (e) {
    console.error("beyond fichiers", e instanceof Error ? e.message : e);
    return NextResponse.json({ erreur: "Lecture momentanément impossible" }, { status: 503, headers: { ...NO_STORE, "Retry-After": "120" } });
  }
}
