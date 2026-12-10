import { type NextRequest, NextResponse } from "next/server";
import { NEXT_PATH_HEADER } from "@/lib/next-path";

/** A per-request nonce Content-Security-Policy. Next reads the nonce from the request's
 * header and puts it on every script and style tag it renders. */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'",
    // 'strict-dynamic' lets the nonced scripts load the chunks they import; React's dev tooling needs eval.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // next dev injects <style> tags without a nonce, and a nonce would make browsers ignore 'unsafe-inline'.
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", policy);
  // The page being rendered, for lib/server.ts to come back to after signing in. Next strips its
  // own `_rsc` before this runs; dropping it here too keeps it out of the URL either way.
  const url = request.nextUrl.clone();
  url.searchParams.delete("_rsc");
  requestHeaders.set(NEXT_PATH_HEADER, url.pathname + url.search);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only. Not /api: uploads stream through its rewrite and proxy would buffer them.
      // Not static files, icons or the health check, which need no nonce.
      source:
        "/((?!api(?:/|$)|_next/static|_next/image|favicon\\.ico|icon|apple-icon|robots\\.txt|sitemap\\.xml|healthz(?:/|$)).*)",
      // Prefetches return no HTML to put a nonce in.
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
