import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { db } from "@/lib/supabase";

const KINDS = new Set(["impression", "open_source", "open_long_fr", "expand", "date_cle", "lang_toggle", "dwell", "skip"]);
/** Types arrivés avec les migrations 0056 (dwell) et 0070 (skip, « Passer » du tri rapide) : si la base n'a pas encore sa contrainte élargie, ils sont mis de côté */
const NEWER_KINDS = new Set(["dwell", "skip"]);
/** « Lire » sur la carte (texte de l'article affiché sur place) : c'est une ouverture d'article, comptée comme open_source */
const ALIASES: Record<string, string> = { open_article_text: "open_source" };
const MAX_BYTES = 100_000;
const MAX_EVENTS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** text/plain : envoi immédiat au clic (fetch keepalive ou beacon), type « simple » envoyé sans requête préalable */
const TYPES = new Set(["application/json", "text/plain"]);

type Event = { id: string; cluster_id: number; kind: string; session: string; page: string; rank: number | null; mode: string | null };

/**
 * Seulement le site lui-même : l'en-tête Origin est obligatoire (tous les navigateurs l'envoient sur un POST,
 * beacon compris) et doit désigner exactement cet hôte. Absente, « null », un autre hôte ou un sous-domaine : refus.
 */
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

/** Événement valide ou null (un événement invalide ou d'un type inconnu est ignoré, jamais tout le lot) */
function parseEvent(e: unknown): { event: Event | null; unknownKind: boolean } {
  if (!e || typeof e !== "object") return { event: null, unknownKind: false };
  const r = { ...(e as Record<string, unknown>) };
  if (typeof r.kind === "string" && ALIASES[r.kind]) r.kind = ALIASES[r.kind];
  if (typeof r.kind !== "string" || !KINDS.has(r.kind)) return { event: null, unknownKind: true };
  const cid = Number(r.cluster_id);
  const rank = r.rank == null ? null : Number(r.rank);
  if (
    typeof r.id !== "string" || !UUID.test(r.id) || !Number.isSafeInteger(cid) || cid <= 0 ||
    typeof r.session !== "string" || !/^[a-z0-9]{8,40}$/.test(r.session) ||
    typeof r.page !== "string" || !/^[a-z0-9/_-]{1,60}$/.test(r.page) ||
    (rank !== null && (!Number.isInteger(rank) || rank < 0 || rank > 5000))
  )
    return { event: null, unknownKind: false };
  return { event: { id: r.id, cluster_id: cid, kind: r.kind, session: r.session, page: r.page, rank, mode: typeof r.mode === "string" ? r.mode.slice(0, 80) : null }, unknownKind: false };
}

/** Navigation d'Emmanuel (cartes vues, articles ouverts…), envoyée par le site en tâche de fond */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!TYPES.has(type)) return new NextResponse(null, { status: 415 });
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
  if (body.length > MAX_EVENTS) return new NextResponse(null, { status: 413 });
  const events: Event[] = [];
  let unknown = 0;
  let invalid = 0;
  for (const e of body) {
    const r = parseEvent(e);
    if (r.event) events.push(r.event);
    else if (r.unknownKind) unknown++;
    else invalid++;
  }
  let skipped = 0;
  if (events.length) {
    const supabase = db();
    let { error } = await supabase.rpc("interactions_log", { p_events: events });
    // Base pas encore migrée (contrainte de type sans « dwell ») : on enregistre le reste plutôt que de tout perdre
    if (error?.code === "23514") {
      const older = events.filter((e) => !NEWER_KINDS.has(e.kind));
      skipped = events.length - older.length;
      ({ error } = older.length ? await supabase.rpc("interactions_log", { p_events: older }) : { error: null });
    }
    if (error) {
      console.error("interactions_log", error.code, error.message);
      return new NextResponse(null, { status: 500 });
    }
  }
  return NextResponse.json({ accepted: events.length - skipped, unknown, invalid, skipped });
}
