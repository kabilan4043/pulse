import { NextResponse, type NextRequest } from "next/server";
import { authConfigured, authRequired, sessionCookieName, verifySessionToken } from "@/lib/session";

/**
 * First gate: sends signed-out visitors to /login (API calls get 401). The page, server actions
 * and API routes check the session again themselves (lib/auth.ts), so this isn't the only defence.
 */
export function proxy(request: NextRequest) {
  if (!authRequired()) return NextResponse.next(); // local dev without a password

  const path = request.nextUrl.pathname;
  const isLogin = path === "/login";
  const isApi = path.startsWith("/api/");

  // Production without a password configured: stay locked rather than open.
  if (!authConfigured()) {
    if (isLogin) return NextResponse.next();
    return isApi ? NextResponse.json({ error: "Pulse is locked: no password configured" }, { status: 503 }) : NextResponse.redirect(new URL("/login", request.url));
  }

  const signedIn = verifySessionToken(request.cookies.get(sessionCookieName())?.value);
  if (signedIn && isLogin) return NextResponse.redirect(new URL("/", request.url));
  if (signedIn || isLogin) return NextResponse.next();

  if (isApi) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const login = new URL("/login", request.url);
  if (path !== "/") login.searchParams.set("next", path);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except Next's static files and the tab icon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
