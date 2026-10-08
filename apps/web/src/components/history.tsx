"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { JobList } from "./job-list";
import { Icon } from "./icon";
import {
  button,
  eyebrow,
  notice,
  pageHeading,
  pageTitle,
  panel,
  panelHeading,
  panelTitle,
  panelTitleGroup,
  subtle,
  textLink,
} from "./ui";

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
      <div className={pageHeading}>
        <div>
          <span className={eyebrow}>YOUR COLLECTION</span>
          <h1 className={pageTitle}>All scrapes</h1>
          <p className="text-13">Every URL, every result. All in one place.</p>
        </div>
        <Link
          className={`${button("dark", "none")} gap-2 rounded-9 px-4.5 py-2.75 text-[13.5px] max-md:px-3.5 max-md:py-2.5 max-md:text-11`}
          href="/dashboard"
        >
          New scrape <Icon name="arrow" size={18} />
        </Link>
      </div>
      <section className={panel}>
        <div className={panelHeading}>
          <div className={panelTitleGroup}>
            <h2 className={panelTitle}>Scrape History</h2>
            <span className={subtle}>
              Chronological log of raw pages and website crawls
            </span>
          </div>
          <button
            className={textLink}
            onClick={() => setVersion((v) => v + 1)}
            disabled={loading}
          >
            <Icon name="refresh" size={15} /> Refresh
          </button>
        </div>
        {error ? (
          <div className={`${notice("error")} mx-6.25`} role="alert">
            <Icon name="retry" size={16} /> {error}
          </div>
        ) : (
          <JobList jobs={jobs} loading={loading} />
        )}
        <div className="flex items-center justify-between border-t border-sage-150 px-6.25 py-4.25 text-11 text-sage-450 max-md:px-5">
          <span>Page {page + 1}</span>
          <div className="flex gap-2">
            <button
              className={button("secondary", "sm")}
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <button
              className={button("secondary", "sm")}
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
