import type { ConfigService } from '@nestjs/config';

/** The HttpOnly cookie that carries a browser's session token. */
export const SESSION_COOKIE = 'nex_session';

/**
 * The session token from a Cookie header, if there is one. Tokens are hex, so the value
 * is used as sent, not URI-decoded: a malformed one is just an unknown token.
 */
export function sessionToken(cookieHeader?: string): string | undefined {
  for (const part of cookieHeader?.split(';') ?? []) {
    const [name, ...value] = part.trim().split('=');
    if (name === SESSION_COOKIE) return value.join('=') || undefined;
  }
  return undefined;
}

/** Whether the session cookie is Secure, and origins https (COOKIE_SECURE, parsed in validateApiEnv). */
export const readCookieSecure = (config: ConfigService): boolean => config.getOrThrow<boolean>('COOKIE_SECURE');

/** A Set-Cookie value for the session; an empty token with maxAge 0 clears it. */
export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * Whether a request comes from the app's own pages: its Origin must match the host the
 * browser used. Next.js forwards that host in X-Forwarded-Host when it proxies /api.
 * SameSite=Lax already keeps the cookie off cross-site posts; this also stops other
 * origins on the same site, such as another port on localhost.
 */
export function isSameOrigin(
  headers: { origin?: string; host?: string; 'x-forwarded-host'?: string | string[] },
  secure: boolean,
): boolean {
  const forwarded = headers['x-forwarded-host'];
  const host = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0].trim() || headers.host;
  if (!headers.origin || !host) return false;
  try {
    return new URL(headers.origin).origin === `${secure ? 'https' : 'http'}://${host}`;
  } catch {
    return false;
  }
}
