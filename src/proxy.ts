// ============================================================
// PhoneShop Pro - request-time route protection (Next.js 16 proxy)
// ============================================================

import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";

const AUTH_PAGES = ["/login", "/register", "/forgot-password", "/reset-password"];

export async function proxy(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  const { pathname } = req.nextUrl;
  const isAuthed = Boolean(token && !token.revoked);

  if (!isAuthed) {
    if (AUTH_PAGES.includes(pathname)) return NextResponse.next();
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(url);
  }

  if (pathname === "/login" || pathname === "/register") {
    const url = req.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard",
    "/dashboard/:path*",
    "/repairs",
    "/repairs/:path*",
    "/customers",
    "/customers/:path*",
    "/sales",
    "/sales/:path*",
    "/inventory",
    "/inventory/:path*",
    "/transfers",
    "/transfers/:path*",
    "/trade-ins",
    "/trade-ins/:path*",
    "/purchase-orders",
    "/purchase-orders/:path*",
    "/suppliers",
    "/suppliers/:path*",
    "/expenses",
    "/expenses/:path*",
    "/treasury",
    "/treasury/:path*",
    "/reports",
    "/reports/:path*",
    "/ai-assistant",
    "/ai-assistant/:path*",
    "/settings",
    "/settings/:path*",
    "/users",
    "/users/:path*",
    "/notifications",
    "/notifications/:path*",
    "/billing",
    "/billing/:path*",
    "/admin",
    "/admin/:path*",
    "/login",
    "/register",
    "/reset-password",
  ],
};
