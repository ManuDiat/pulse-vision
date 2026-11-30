import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { readArchiveDay } from "@/lib/archive";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Un jour de l'archive froide (dépôt privé GitHub, lu avec ARCHIVE_TOKEN) : liste légère des news du jour.
 * Session obligatoire. 503 si l'archive n'est pas configurée ou le dépôt inaccessible, 404 si le jour n'y est pas.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ day: string }> }) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401, headers: NO_STORE });
  const { day } = await params;
  const r = await readArchiveDay(day);
  if (!r.ok) {
    const status =
      r.reason === "not_configured" || r.reason === "access" ? 503 : r.reason === "not_archived" || r.reason === "missing" ? 404 : r.reason === "too_big" ? 413 : 502;
    return NextResponse.json({ error: r.message, reason: r.reason }, { status, headers: NO_STORE });
  }
  return NextResponse.json(r, { headers: NO_STORE });
}
