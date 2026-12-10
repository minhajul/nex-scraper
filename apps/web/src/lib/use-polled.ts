// biome-ignore-all lint/correctness/useExhaustiveDependencies: the caller's `deps` say when to start over; `load` and `keepPolling` are new every render.
"use client";
import { type DependencyList, useEffect, useState } from "react";

const POLL_MS = 2_500;

/**
 * Loads `load()`, then loads it again every 2.5s while `keepPolling` says the result is
 * still changing, such as a job that is queued or running. Starts over, with the data
 * cleared, whenever `deps` change. A failed load stops polling and is returned as `error`.
 */
export function usePolled<T>(
  load: () => Promise<T>,
  keepPolling: (result: T) => boolean,
  deps: DependencyList,
): { data: T | null; error: string; loading: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setData(null);
    setError("");
    setLoading(true);
    async function poll() {
      try {
        const result = await load();
        if (cancelled) return;
        setData(result);
        setError("");
        if (keepPolling(result)) timer = setTimeout(poll, POLL_MS);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, deps);
  return { data, error, loading };
}
