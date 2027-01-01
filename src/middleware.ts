import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { BEYOND_PATHS } from "@/lib/read-key";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";

export async function middleware(req: NextRequest) {
  // Lecture de Beyond : ces adresses exactes vérifient leur propre clé, elles n'ont pas de session
  if (BEYOND_PATHS.includes(req.nextUrl.pathname)) return NextResponse.next();
  let ok = false;
  try {
    ok = await verifySession(req.cookies.get(AUTH_COOKIE)?.value);
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.message : "Configuration invalide", { status: 500 });
  }
  if (ok) {
    const res = NextResponse.next();
    // Suivi des visites sur le fil (pour le marqueur « Nouveau »)
    if (["/", "/fil", "/accueil"].includes(req.nextUrl.pathname) && req.method === "GET" && !req.headers.get("next-router-prefetch")) {
      const now = Date.now();
      const prev = previousVisit(now, req.cookies.get(VISIT_LAST)?.value, req.cookies.get(VISIT_PREV)?.value);
      const opts = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: 400 * 86400 };
      res.cookies.set(VISIT_LAST, String(now), opts);
      if (prev !== null) res.cookies.set(VISIT_PREV, String(prev), opts);
    }
    return res;
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Défense en profondeur seulement : chaque action vérifie aussi la session (requireAuth).
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico).*)"],
};
