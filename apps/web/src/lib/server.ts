import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Capabilities, NO_CAPABILITIES } from "./client";

export const SESSION_COOKIE = "nex_session";
export const apiUrl = () => process.env.API_URL || "http://localhost:3001";

export async function requireUser(): Promise<{ id: string; email: string }> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect("/login");
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}/api/auth/me`, {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("The API is unavailable. Please try again shortly.");
  }
  if (response.status === 401) redirect("/login");
  if (!response.ok)
    throw new Error("Unable to load your account. Please try again shortly.");
  return response.json();
}

export async function getCapabilities(): Promise<Capabilities> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NO_CAPABILITIES;
  try {
    const response = await fetch(`${apiUrl()}/api/capabilities`, {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return response.ok ? await response.json() : NO_CAPABILITIES;
  } catch {
    return NO_CAPABILITIES;
  }
}
