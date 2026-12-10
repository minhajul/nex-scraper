// biome-ignore-all lint/correctness/useExhaustiveDependencies: the caller's `deps` say when to start over; `load` and `keepPolling` are new every render.
"use client";
import { type DependencyList, useCallback, useEffect, useRef, useState } from "react";

/** Wait before the next load, by failures in a row: polling after a success, then backoff. */
const DELAYS_MS = [2_500, 2_500, 5_000, 10_000, 30_000];

/**
 * Loads `load()`, then loads it again every 2.5s while `keepPolling` says the result is
 * still changing, such as a job that is queued or running. Starts over, with the data
 * cleared, whenever `deps` change.
 *
 * A failed load is returned as `error` and keeps the last good `data`. It is retried with
 * backoff (2.5s, 5s, 10s, then every 30s) as long as there is no data yet or the last good
 * result still wanted polling; the next success clears the error. Polling pauses while the
 * tab is hidden and loads again as soon as it is visible. `retry()` loads again right away.
 *
 * `initialData`, such as a result the server already loaded, is shown from the first render
 * instead of loading it again; polling starts only if `keepPolling(initialData)`. It is used
 * until `deps` first change.
 */
export function usePolled<T>(
  load: () => Promise<T>,
  keepPolling: (result: T) => boolean,
  deps: DependencyList,
  initialData?: T,
): { data: T | null; error: string; loading: boolean; retry: () => void } {
  const [data, setData] = useState<T | null>(initialData ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(initialData === undefined);
  const loadNow = useRef(() => {});
  // `initialData` stands for the first `deps` only (Strict Mode runs the effect twice with them).
  const firstDeps = useRef(deps);
  const depsChanged = useRef(false);
  useEffect(() => {
    if (!sameDeps(firstDeps.current, deps)) depsChanged.current = true;
    const start = depsChanged.current ? undefined : initialData;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    // Whether to load again: true until a good result says it is final.
    let wanted = start === undefined || keepPolling(start);
    let failures = 0;
    if (start === undefined) {
      setData(null);
      setError("");
      setLoading(true);
    }

    function tick() {
      // While the tab is hidden the load waits for `visibilitychange`.
      if (!document.hidden) void poll();
    }
    async function poll() {
      if (inFlight) return;
      inFlight = true;
      // A visibility change or retry() can come before the scheduled load.
      clearTimeout(timer);
      try {
        const result = await load();
        if (cancelled) return;
        setData(result);
        setError("");
        failures = 0;
        wanted = keepPolling(result);
      } catch (err) {
        if (cancelled) return;
        setError((err as Error).message);
        failures += 1;
      } finally {
        inFlight = false;
        if (!cancelled) {
          setLoading(false);
          if (wanted) timer = setTimeout(tick, DELAYS_MS[Math.min(failures, DELAYS_MS.length - 1)]);
        }
      }
    }
    function onVisibilityChange() {
      if (!document.hidden && wanted) void poll();
    }

    loadNow.current = () => {
      if (inFlight) return;
      setLoading(true);
      void poll();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (start === undefined) void poll();
    else if (wanted) timer = setTimeout(tick, DELAYS_MS[0]);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, deps);
  const retry = useCallback(() => loadNow.current(), []);
  return { data, error, loading, retry };
}

const sameDeps = (a: DependencyList, b: DependencyList) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
