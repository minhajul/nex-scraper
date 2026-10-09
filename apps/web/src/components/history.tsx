"use client";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { JobList } from "./job-list";
import { Icon } from "./icon";
import { alert, btn, card, pageDescription, pageTitle } from "./ui";

const PAGE_SIZE = 25;
export function History() {
  const [page, setPage] = useState(0);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    setJobs([]);
    setError("");
    async function load() {
      try {
        const result = await api<Job[]>(
          `scrape?offset=${page * PAGE_SIZE}&limit=${PAGE_SIZE + 1}`,
        );
        if (!cancelled) {
          setJobs(result.slice(0, PAGE_SIZE));
          setMore(result.length > PAGE_SIZE);
          setError("");
          if (result.some(active)) timer = setTimeout(load, 2500);
        }
      } catch (error) {
        if (!cancelled) setError((error as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [page, version]);
  return (
    <>
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>All scrapes</h1>
          <p className={pageDescription}>
            Every URL, every result. All in one place.
          </p>
        </div>
        <button
          className={btn("secondary", "sm")}
          onClick={() => setVersion((v) => v + 1)}
          disabled={loading}
        >
          <Icon
            name="refresh"
            size={15}
            className={loading ? "animate-spin motion-reduce:animate-none" : ""}
          />
          Refresh
        </button>
      </div>
      <section className={`${card} overflow-hidden`}>
        {error ? (
          <div className="p-6">
            <div className={alert("error")} role="alert">
              <Icon name="alert" size={16} className="mt-0.5" /> {error}
            </div>
          </div>
        ) : (
          <JobList jobs={jobs} loading={loading} />
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3.5 text-[13px] text-slate-500 max-md:px-4">
          <span>Page {page + 1}</span>
          <div className="flex gap-2">
            <button
              className={btn("secondary", "sm")}
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => p - 1)}
            >
              <Icon name="back" size={14} /> Previous
            </button>
            <button
              className={btn("secondary", "sm")}
              disabled={!more || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next <Icon name="arrow" size={14} />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
