import type { Capabilities, JobKind, JobResponse } from "@nex/shared";
import { loginUrl } from "./next-path";

/** How long a request may take before it fails, unless the caller passes its own `timeout`. */
const DEFAULT_TIMEOUT_MS = 30_000;
const TIMEOUT_MESSAGE = "The request timed out. Please try again.";
const UNAVAILABLE_MESSAGE = "The API is unavailable. Please try again shortly.";

/**
 * Calls the API through this app's proxy and returns its JSON, or throws an Error with a message
 * to show. Fails after `timeout` ms (30s by default; `null` for no deadline of its own). Aborting
 * the caller's `signal` rejects with the fetch's own AbortError, so the caller can tell it apart
 * from a failure and ignore it.
 *
 * A 401 means the session ended: the browser goes to sign in, coming back here afterwards, and
 * the returned promise never settles, so the page shows no error while it navigates away.
 */
export async function api<T>(
  path: string,
  { timeout = DEFAULT_TIMEOUT_MS, ...options }: RequestInit & { timeout?: number | null } = {},
): Promise<T> {
  const deadline = timeout === null ? null : AbortSignal.timeout(timeout);
  const signal = AbortSignal.any([options.signal, deadline].filter((s): s is AbortSignal => s != null));
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`/api/${path}`, {
      ...options,
      signal,
      headers: {
        // FormData (file uploads) sets its own multipart content type.
        ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      cache: "no-store",
    });
    // A gateway error page instead of JSON means the API couldn't be reached.
    if (response.status !== 204)
      body = await response.json().catch((err) => {
        if (signal.aborted) throw err;
        return { message: UNAVAILABLE_MESSAGE };
      });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    if (deadline?.aborted) throw new Error(TIMEOUT_MESSAGE);
    // Offline, or the app itself is unreachable.
    throw new Error(UNAVAILABLE_MESSAGE);
  }
  if (response.status === 204) return undefined as T;
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("auth/")) {
      window.location.assign(loginUrl(window.location.pathname + window.location.search));
      return new Promise<T>(() => {});
    }
    const { message } = (body ?? {}) as { message?: string | string[] };
    throw new Error(Array.isArray(message) ? message.join(". ") : message || "Something went wrong. Try again.");
  }
  return body as T;
}

/** A job or chat id, as the API makes them. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A job's name to show: its title, else its file name, else its URL (shortened by `formatUrl`). */
export const jobName = (
  job: Pick<JobResponse, "title" | "fileName" | "url">,
  formatUrl: (url: string) => string = (url) => url,
) => job.title || job.fileName || formatUrl(job.url);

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
