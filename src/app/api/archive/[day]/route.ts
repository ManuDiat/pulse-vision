import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { readArchiveDay } from "@/lib/archive";

export const dynamic = "force-dynamic";

/**
 * Un jour de l'archive froide (dépôt privé GitHub, lu avec ARCHIVE_TOKEN) : liste légère des news du jour.
 * Session obligatoire. 503 si l'archive n'est pas configurée, 404 si le jour n'y est pas.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ day: string }> }) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  const { day } = await params;
  const r = await readArchiveDay(day);
  if (!r.ok) {
    const status = r.reason === "not_configured" ? 503 : r.reason === "not_found" ? 404 : 502;
    return NextResponse.json({ error: r.message }, { status, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(r, { headers: { "Cache-Control": "private, max-age=3600" } });
}
