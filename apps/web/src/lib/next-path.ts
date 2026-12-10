/**
 * The `next` query parameter of /login and /register: where to go after signing in. Returns it
 * when it is a path on this site, otherwise undefined (go to the dashboard). Parsing it the way the
 * browser will rejects look-alikes such as "//host", "/\host" or "/\t/host" that leave the site.
 */
export function safeNextPath(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return undefined;
  const base = "http://same.origin";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return undefined;
  }
  if (url.origin !== base) return undefined;
  // "/..//host" normalizes to "//host".
  const path = url.pathname + url.search + url.hash;
  return path.startsWith("//") ? undefined : path;
}

/**
 * The request header in which src/proxy.ts passes the page's path and query on to the server, so
 * a server-side redirect to sign in can come back to it (a layout isn't told the path it renders).
 */
export const NEXT_PATH_HEADER = "x-next-path";

/**
 * The sign-in page (or `page`, such as /register) with `next`, the path to come back to after
 * signing in, which must already be a path on this site (see safeNextPath). The home page and the
 * sign-in page itself aren't worth coming back to, so they are left out.
 */
export function loginUrl(next?: string, page: "/login" | "/register" = "/login"): string {
  const path = next?.split(/[?#]/)[0];
  if (!next || path === "/" || path === "/login") return page;
  return `${page}?next=${encodeURIComponent(next)}`;
}
