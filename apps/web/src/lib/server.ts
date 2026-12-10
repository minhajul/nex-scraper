import "server-only";
import type { Capabilities, User } from "@nex/shared";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { API_URL } from "./api-url";
import { NO_CAPABILITIES } from "./client";

/** The browser's cookies, to pass its session on to the API. Reading request headers
 * also marks the page as rendered per request, so call this outside any try/catch. */
async function browserCookies(): Promise<string> {
  return (await headers()).get("cookie") ?? "";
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
  if (response.status === 401) redirect("/login");
  if (!response.ok) throw new Error("Unable to load your account. Please try again shortly.");
  return response.json();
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
