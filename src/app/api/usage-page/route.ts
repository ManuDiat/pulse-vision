import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { dubaiDay, isPageUsageSend } from "@/lib/page-usage";
import { viewBySlug } from "@/lib/views";

const MAX_BYTES = 500;
/** text/plain : type « simple » que le navigateur envoie même au départ de la page (beacon) */
const TYPES = new Set(["application/json", "text/plain"]);

/** Seulement le site lui-même (même règle que /api/interactions) */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || origin === "null") return false;
  try {
    const u = new URL(origin);
    return (u.protocol === "https:" || u.protocol === "http:") && u.host.toLowerCase() === host.split(",")[0].trim().toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Usage d'une page (src/components/PageUsage.tsx) : visite, secondes actives, défilement, jour de Dubaï.
 * Le temps passé sur une vue (/vues?v=…) alimente aussi view_usage (Réglages), dans la même écriture en base.
 */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!TYPES.has(type)) return new NextResponse(null, { status: 415 });
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BYTES) return new NextResponse(null, { status: 413 });
  let body: unknown;
  try {
    const buf = await req.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return new NextResponse(null, { status: 413 });
    body = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!isPageUsageSend(body)) return new NextResponse(null, { status: 400 });
  const u = body;
  // Jour de Dubaï : aujourd'hui, ou hier pour un envoi parti juste avant minuit
  const now = Date.now();
  if (u.day !== dubaiDay(new Date(now)) && u.day !== dubaiDay(new Date(now - 86_400_000))) return new NextResponse(null, { status: 400 });
  const viewTime = u.page === "vues" && u.detail !== "" && viewBySlug.get(u.detail)?.ready === true;
  const { error } = await db().rpc("page_usage_add", {
    p_page: u.page, p_detail: u.detail, p_day: u.day, p_visit: u.visit, p_seconds: u.seconds, p_scroll: u.scroll, p_deep: u.deep, p_view_time: viewTime,
  });
  if (error) {
    console.error("page_usage_add", error.code, error.message);
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(null, { status: 204 });
}
