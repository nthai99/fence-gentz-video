import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "./lib/session";

const PUBLIC_PATHS = new Set(["/login", "/api/login"]);

// PWA files must load without a login cookie or "Install" fails.
const PWA_PATHS = new Set(["/manifest.webmanifest", "/sw.js", "/apple-icon.png", "/icon.svg"]);

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.has(pathname) || PWA_PATHS.has(pathname) || pathname.startsWith("/icons/")) {
    return NextResponse.next();
  }

  // Vercel Blob calls /api/blob server-to-server when an upload finishes
  // (onUploadCompleted). It has no cookie; handleUpload verifies its signature.
  if (
    pathname === "/api/blob" &&
    req.method === "POST" &&
    req.headers.has("x-vercel-signature")
  ) {
    return NextResponse.next();
  }

  const ok = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except Next internals and files with an extension (static assets,
  // which also covers the PWA files above; the explicit list is a safety net).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)"],
};
