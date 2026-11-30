import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { db } from "@/lib/supabase";

const KINDS = new Set(["impression", "open_source", "open_long_fr", "expand", "date_cle", "lang_toggle", "dwell"]);
const MAX_BYTES = 100_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Event = { id: string; cluster_id: number; kind: string; session: string; page: string; rank: number | null; mode: string | null };

/** Navigation d'Emmanuel (cartes vues, articles ouverts…), envoyée par le site en tâche de fond */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  // Seulement le site lui-même, en JSON, et des lots de taille raisonnable
  const origin = req.headers.get("origin");
  let sameHost = true;
  try {
    sameHost = !origin || new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    sameHost = false;
  }
  if (!sameHost) return new NextResponse(null, { status: 403 });
  // text/plain : envoi immédiat au clic (fetch keepalive ou beacon), type que tous les navigateurs envoient
  // sans requête préalable quand la page part en arrière-plan. Un autre site ne peut pas s'en servir : il
  // n'a ni le cookie de session (SameSite=Lax) ni la bonne origine.
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json") && !type.startsWith("text/plain")) return new NextResponse(null, { status: 415 });
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) return new NextResponse(null, { status: 413 });
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return new NextResponse(null, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!Array.isArray(body)) return new NextResponse(null, { status: 400 });
  const events: Event[] = [];
  if (body.length > 200) return new NextResponse(null, { status: 413 });
  for (const e of body as Record<string, unknown>[]) {
    if (!e || typeof e !== "object") continue;
    const cid = Number(e.cluster_id);
    const rank = e.rank == null ? null : Number(e.rank);
    if (
      typeof e.id !== "string" || !UUID.test(e.id) || !Number.isSafeInteger(cid) || cid <= 0 ||
      typeof e.kind !== "string" || !KINDS.has(e.kind) ||
      typeof e.session !== "string" || !/^[a-z0-9]{8,40}$/.test(e.session) ||
      typeof e.page !== "string" || !/^[a-z0-9/_-]{1,60}$/.test(e.page) ||
      (rank !== null && (!Number.isInteger(rank) || rank < 0 || rank > 5000))
    )
      continue;
    events.push({ id: e.id, cluster_id: cid, kind: e.kind, session: e.session, page: e.page, rank, mode: typeof e.mode === "string" ? e.mode.slice(0, 80) : null });
  }
  if (!events.length) return new NextResponse(null, { status: 204 });
  const { error } = await db().rpc("interactions_log", { p_events: events });
  if (error) return new NextResponse(null, { status: 500 });
  return new NextResponse(null, { status: 204 });
}
