import "server-only";
import type { Capabilities, User } from "@nex/shared";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { API_URL } from "./api-url";
import { NO_CAPABILITIES } from "./client";
import { loginUrl, NEXT_PATH_HEADER, safeNextPath } from "./next-path";

/** The browser's cookies, to pass its session on to the API. Reading request headers
 * also marks the page as rendered per request, so call this outside any try/catch. */
async function browserCookies(): Promise<string> {
  return (await headers()).get("cookie") ?? "";
}

/** Sends a signed-out browser to sign in, coming back afterwards to the page it asked for (as
 * src/proxy.ts passed it on: a layout can't otherwise tell which page it is rendering). Call it
 * outside any try/catch: redirect() works by throwing. */
async function redirectToLogin(): Promise<never> {
  redirect(loginUrl(safeNextPath((await headers()).get(NEXT_PATH_HEADER))));
}

/** A GET to the API on behalf of the browser. */
function apiGet(path: string, cookie: string, timeoutMs: number): Promise<Response> {
  return fetch(`${API_URL}/api/${path}`, {
    headers: { cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/** The signed-in user, or null when signed out or the API can't be reached (for public pages). */
export async function currentUser(): Promise<User | null> {
  const cookie = await browserCookies();
  // No cookies, no session: most visitors to public pages need no call to the API.
  if (!cookie) return null;
  try {
    const response = await apiGet("auth/me", cookie, 5_000);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const cookie = await browserCookies();
  let response: Response;
  try {
    response = await apiGet("auth/me", cookie, 10_000);
  } catch {
    throw new Error("The API is unavailable. Please try again shortly.");
  }
  if (response.status === 401) await redirectToLogin();
  if (!response.ok) throw new Error("Unable to load your account. Please try again shortly.");
  return response.json();
}

/**
 * A JSON GET to the API on behalf of the browser. `data` is the body when the API answered 2xx,
 * otherwise null with the `status` it answered (0 when it couldn't be reached), so a page can
 * show its not-found UI on 404 and leave other failures to the browser. A signed-out browser is
 * sent to sign in.
 */
export async function apiGetJson<T>(path: string, timeoutMs = 10_000): Promise<{ data: T | null; status: number }> {
  const cookie = await browserCookies();
  let response: Response;
  let data: T | null = null;
  try {
    response = await apiGet(path, cookie, timeoutMs);
    if (response.ok) data = await response.json();
  } catch {
    return { data: null, status: 0 };
  }
  if (response.status === 401) await redirectToLogin();
  return { data, status: response.status };
}

export async function getCapabilities(): Promise<Capabilities> {
  const cookie = await browserCookies();
  try {
    const response = await apiGet("capabilities", cookie, 5_000);
    return response.ok ? await response.json() : NO_CAPABILITIES;
  } catch {
    return NO_CAPABILITIES;
  }
}
