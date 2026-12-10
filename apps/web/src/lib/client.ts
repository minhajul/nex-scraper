import type { Capabilities, JobKind, JobResponse } from "@nex/shared";

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...options,
    headers: {
      // FormData (file uploads) sets its own multipart content type.
      ...(typeof options?.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...options?.headers,
    },
    cache: "no-store",
  });
  if (response.status === 204) return undefined as T;
  // A gateway error page instead of JSON means the API couldn't be reached.
  const body = await response.json().catch(() => ({
    message: "The API is unavailable. Please try again shortly.",
  }));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("auth/"))
      window.location.assign("/login");
    throw new Error(
      Array.isArray(body.message)
        ? body.message.join(". ")
        : body.message || "Something went wrong. Try again.",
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
export const active = (job: JobResponse) =>
  job.status === "queued" || job.status === "running";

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
