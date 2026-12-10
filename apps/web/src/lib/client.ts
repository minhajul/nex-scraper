import type { Capabilities, JobKind, JobResponse } from "@nex/shared";

/** How long a request may take before it fails, unless the caller passes its own `timeout`. */
const DEFAULT_TIMEOUT_MS = 30_000;
/**
 * For requests that wait on slow work, such as Ask (the API's answer budget is 180s) and uploads.
 * Matches `proxyTimeout` in next.config.ts: the proxy gives up after this anyway.
 */
export const LONG_TIMEOUT_MS = 200_000;
const TIMEOUT_MESSAGE = "The request timed out. Please try again.";
const UNAVAILABLE_MESSAGE = "The API is unavailable. Please try again shortly.";

/**
 * Calls the API through this app's proxy and returns its JSON, or throws an Error with a message
 * to show. Fails after `timeout` ms (30s by default). Aborting the caller's `signal` rejects with
 * the fetch's own AbortError, so the caller can tell it apart from a failure and ignore it.
 */
export async function api<T>(
  path: string,
  { timeout = DEFAULT_TIMEOUT_MS, ...options }: RequestInit & { timeout?: number } = {},
): Promise<T> {
  const deadline = AbortSignal.timeout(timeout);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  try {
    return await request<T>(path, { ...options, signal });
  } catch (err) {
    if (deadline.aborted && !options.signal?.aborted) throw new Error(TIMEOUT_MESSAGE);
    throw err;
  }
}

async function request<T>(path: string, options: RequestInit & { signal: AbortSignal }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      ...options,
      headers: {
        // FormData (file uploads) sets its own multipart content type.
        ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      cache: "no-store",
    });
  } catch (err) {
    // Offline, or the app itself is unreachable.
    if (options.signal.aborted) throw err;
    throw new Error(UNAVAILABLE_MESSAGE);
  }
  if (response.status === 204) return undefined as T;
  // A gateway error page instead of JSON means the API couldn't be reached.
  const body = await response.json().catch((err) => {
    if (options.signal.aborted) throw err;
    return { message: UNAVAILABLE_MESSAGE };
  });
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("auth/")) window.location.assign("/login");
    throw new Error(
      Array.isArray(body.message) ? body.message.join(". ") : body.message || "Something went wrong. Try again.",
    );
  }
  return body as T;
}

export const date = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const active = (job: JobResponse) => job.status === "queued" || job.status === "running";

export const NO_CAPABILITIES: Capabilities = {
  search: { enabled: false, model: null },
  uploads: { enabled: false },
};

/** Icon and label for a job's kind. */
export const kindIcon = (kind: JobKind) => (kind === "crawl" ? "globe" : kind === "upload" ? "upload" : "files");
export const kindLabel = (kind: JobKind) =>
  kind === "crawl" ? "Website crawl" : kind === "upload" ? "Uploaded file" : "Single page";

/** Size in KB or MB for display. */
export const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : bytes >= 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${bytes} B`;
