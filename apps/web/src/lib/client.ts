export type Job = {
  id: string;
  url: string;
  status: "queued" | "running" | "completed" | "failed";
  kind: "scrape" | "crawl";
  title: string | null;
  pageCount: number;
  pageTotal: number;
  warning: string | null;
  error: string | null;
  sizeBytes: number | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...options,
    headers: {
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...options?.headers,
    },
    cache: "no-store",
  });
  if (response.status === 204) return undefined as T;
  const body = await response.json();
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
export const active = (job: Job) =>
  job.status === "queued" || job.status === "running";

export type Capabilities = {
  storage: "r2" | "s3";
  search: { enabled: boolean; model: string | null };
};

export const NO_CAPABILITIES: Capabilities = {
  storage: "s3",
  search: { enabled: false, model: null },
};

export const storageLabel = (c: Capabilities) =>
  c.storage === "r2" ? "Cloudflare R2" : "S3 storage";

export const modelLabel = (c: Capabilities) =>
  c.search.model?.split("/").pop() ?? null;
