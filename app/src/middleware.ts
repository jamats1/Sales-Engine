import { NextRequest, NextResponse } from "next/server";

/**
 * Edge guard: unauthenticated requests to app pages bounce to /login.
 * Full session verification happens server-side in requireAppContext();
 * this is the fast outer gate.
 *
 * IMPORTANT: redirects always use a relative path (`/login`) so the
 * browser resolves them against the actual request host.  Cloning
 * `req.nextUrl` and mutating only `pathname` would preserve the
 * internal bind address (127.0.0.1:3000) when running behind a
 * reverse proxy, causing production users to be sent to localhost.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api/auth/login") ||
    pathname.startsWith("/api/email/unsubscribe") ||
    pathname.startsWith("/api/email/webhooks") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }
  const hasSession =
    req.cookies.has("se_session") ||
    req.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.endsWith("-auth-token"));
  if (!hasSession) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    // Build the correct origin from proxy headers so the redirect
    // goes to the actual request host (e.g. https://sales.huanda.shop)
    // instead of the internal bind address (127.0.0.1:3000).
    const proto = req.headers.get("x-forwarded-proto") ?? "http";
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
    const origin = `${proto}://${host}`;
    return NextResponse.redirect(new URL("/login", origin), 302);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
