import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";

export async function middleware(req: NextRequest) {
  let ok = false;
  try {
    ok = await verifySession(req.cookies.get(AUTH_COOKIE)?.value);
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.message : "Configuration invalide", { status: 500 });
  }
  if (ok) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Défense en profondeur seulement : chaque action vérifie aussi la session (requireAuth).
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico).*)"],
};
