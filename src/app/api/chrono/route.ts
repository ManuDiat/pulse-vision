import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { CHRONO_KEEP_DAYS, isChronoEntry, type ChronoEntry } from "@/lib/chrono";

const MAX_BYTES = 10_000;
const MAX_ENTRIES = 20;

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

/** Temps de chargement des pages, mesurés par le navigateur (src/components/PageChrono.tsx) */
export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(AUTH_COOKIE)?.value))) return new NextResponse(null, { status: 401 });
  if (!sameOrigin(req)) return new NextResponse(null, { status: 403 });
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return new NextResponse(null, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!Array.isArray(body) || body.length > MAX_ENTRIES) return new NextResponse(null, { status: 400 });
  const rows: ChronoEntry[] = body.filter(isChronoEntry).map((e) => ({ path: e.path, detail: e.detail ?? null, kind: e.kind, ms: Math.round(e.ms) }));
  if (!rows.length) return NextResponse.json({ accepted: 0 });
  const supabase = db();
  const { error } = await supabase.from("page_timings").insert(rows);
  if (error) {
    // Table pas encore créée (migration 0069) ou base indisponible : la mesure est simplement perdue
    console.error("page_timings", error.code, error.message);
    return new NextResponse(null, { status: 500 });
  }
  // Nettoyage de temps en temps : on ne garde que les derniers jours
  if (Math.random() < 0.05)
    await supabase.from("page_timings").delete().lt("at", new Date(Date.now() - CHRONO_KEEP_DAYS * 86_400_000).toISOString());
  return NextResponse.json({ accepted: rows.length });
}
