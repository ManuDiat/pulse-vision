import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { viewBySlug } from "@/lib/views";

/**
 * Temps passé sur une vue, envoyé par le navigateur (sendBeacon quand la page part en arrière-plan).
 * Corps : {"view": "<slug>", "seconds": <entier>}. Plafonné à 30 minutes par envoi (aussi en base).
 */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  const origin = req.headers.get("origin");
  let sameHost = true;
  try {
    sameHost = !origin || new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    sameHost = false;
  }
  if (!sameHost) return new NextResponse(null, { status: 403 });
  if (Number(req.headers.get("content-length") ?? "0") > 500) return new NextResponse(null, { status: 413 });
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 500) return new NextResponse(null, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const { view, seconds } = (body ?? {}) as { view?: unknown; seconds?: unknown };
  const s = typeof seconds === "number" ? seconds : NaN;
  if (typeof view !== "string" || !viewBySlug.get(view)?.ready || !Number.isInteger(s) || s < 1 || s > 1800) return new NextResponse(null, { status: 400 });
  const { error } = await db().rpc("view_usage_time", { p_view: view, p_seconds: s });
  if (error) {
    console.error(`view_usage_time(${view}) : ${error.message}`);
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(null, { status: 204 });
}
