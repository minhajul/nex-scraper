"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { JobList } from "./job-list";
import { Icon } from "./icon";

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
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR COLLECTION</span>
          <h1>All scrapes</h1>
          <p>Every URL, every result. All in one place.</p>
        </div>
        <Link className="button dark" href="/dashboard">
          New scrape <Icon name="arrow" size={18} />
        </Link>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div className="panel-title-group">
            <h2>Scrape History</h2>
            <span className="subtle">Chronological log of raw pages and website crawls</span>
          </div>
          <button
            className="text-link"
            onClick={() => setVersion((v) => v + 1)}
            disabled={loading}
          >
            <Icon name="refresh" size={15} /> Refresh
          </button>
        </div>
        {error ? (
          <div className="notice error" role="alert">
            <Icon name="retry" size={16} /> {error}
          </div>
        ) : (
          <JobList jobs={jobs} loading={loading} />
        )}
        <div className="pagination">
          <span>Page {page + 1}</span>
          <div>
            <button
              className="button secondary small"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <button
              className="button secondary small"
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
