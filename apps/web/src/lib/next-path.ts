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
