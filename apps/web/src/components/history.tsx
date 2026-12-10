"use client";
import type { JobResponse } from "@nex/shared";
import { useState } from "react";
import { active, api } from "@/lib/client";
import { usePolled } from "@/lib/use-polled";
import { Alert } from "./feedback";
import { Icon } from "./icon";
import { JobList } from "./job-list";
import { btn, card, pageDescription, pageTitle } from "./ui";

const PAGE_SIZE = 25;
export function History() {
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  // One extra row says whether there is a next page.
  const { data, error, loading } = usePolled(
    () => api<JobResponse[]>(`scrape?offset=${page * PAGE_SIZE}&limit=${PAGE_SIZE + 1}`),
    (result) => result.some(active),
    [page, version],
  );
  const jobs = data?.slice(0, PAGE_SIZE) ?? [];
  const more = (data?.length ?? 0) > PAGE_SIZE;
  return (
    <>
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>All scrapes</h1>
          <p className={pageDescription}>Every URL, every result. All in one place.</p>
        </div>
        <button
          type="button"
          className={btn("secondary", "sm")}
          onClick={() => setVersion((v) => v + 1)}
          disabled={loading}
        >
          <Icon name="refresh" size={15} className={loading ? "animate-spin motion-reduce:animate-none" : ""} />
          Refresh
        </button>
      </div>
      <section className={`${card} overflow-hidden`}>
        {error ? (
          <div className="p-6">
            <Alert>{error}</Alert>
          </div>
        ) : (
          <JobList jobs={jobs} loading={loading} />
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3.5 text-[13px] text-slate-500 max-md:px-4">
          <span>Page {page + 1}</span>
          <div className="flex gap-2">
            <button
              type="button"
              className={btn("secondary", "sm")}
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => p - 1)}
            >
              <Icon name="back" size={14} /> Previous
            </button>
            <button
              type="button"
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
