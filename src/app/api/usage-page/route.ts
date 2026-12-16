import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { isPageUsageSend } from "@/lib/page-usage";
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
 * Usage d'une page (src/components/PageUsage.tsx) : visite, secondes actives, défilement.
 * Le temps passé sur une vue (/vues?v=…) alimente aussi view_usage, lu dans Réglages (ancien /api/vue-temps).
 */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!TYPES.has(type)) return new NextResponse(null, { status: 415 });
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BYTES) return new NextResponse(null, { status: 413 });
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return new NextResponse(null, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!isPageUsageSend(body)) return new NextResponse(null, { status: 400 });
  const u = body;
  const supabase = db();
  const isView = u.page === "vues" && u.detail !== "" && viewBySlug.get(u.detail)?.ready === true;
  const [page, view] = await Promise.all([
    supabase.rpc("page_usage_add", { p_page: u.page, p_detail: u.detail, p_visit: u.visit, p_seconds: u.seconds, p_scroll: u.scroll, p_deep: u.deep }),
    isView && u.seconds > 0 ? supabase.rpc("view_usage_time", { p_view: u.detail, p_seconds: u.seconds }) : Promise.resolve({ error: null }),
  ]);
  if (page.error) console.error("page_usage_add", page.error.code, page.error.message);
  if (view.error) console.error(`view_usage_time(${u.detail})`, view.error.message);
  if (page.error || view.error) return new NextResponse(null, { status: 500 });
  return new NextResponse(null, { status: 204 });
}
