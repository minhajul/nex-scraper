"use client";
import type { JobResponse, JobStatus } from "@nex/shared";
import Link from "next/link";
import { date, fileSize, kindIcon, kindLabel } from "@/lib/client";
import { Alert, EmptyState, ErrorState, Loading } from "./feedback";
import { Icon } from "./icon";
import { btn, link, statusDot, statusPill } from "./ui";

function safeHostname(rawUrl: string) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

export function Status({ status, label, className = "" }: { status: JobStatus; label?: string; className?: string }) {
  return (
    <span className={`${statusPill(status)} ${className}`}>
      <span className={statusDot(status)} />
      {label ?? status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

const headCell = "px-4 py-3 text-xs font-medium text-slate-500 first:pl-6 last:pr-6 max-md:first:pl-4 max-md:last:pr-4";
const bodyCell = "px-4 py-3.5 text-[13px] first:pl-6 last:pr-6 max-md:first:pl-4 max-md:last:pr-4";
const hideOnMobile = "max-md:hidden";

/**
 * The scrapes table, or its loading, empty or error state. `error` is the last load's failure:
 * with no jobs to show it replaces the list (an outage must not look like an empty account);
 * otherwise it is a notice above the jobs from the last good load.
 */
export function JobList({
  jobs,
  loading,
  error = "",
  onRetry,
}: {
  jobs: JobResponse[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
}) {
  if (error && !jobs.length)
    return (
      <ErrorState title="We couldn’t load your scrapes" onRetry={onRetry} retrying={loading}>
        {error}
      </ErrorState>
    );
  if (loading && !jobs.length) return <Loading label="Loading your scrapes…" />;
  if (!jobs.length)
    return (
      <EmptyState title="Your collection starts here">
        <p className="mb-4">Submit a URL and your scrapes will appear here.</p>
        <Link className={link} href="/dashboard">
          Create a scrape <Icon name="arrow" size={16} />
        </Link>
      </EmptyState>
    );
  return (
    <>
      {error && (
        <div className="px-6 pt-4 max-md:px-4">
          <Alert
            variant="warning"
            action={
              <button type="button" className={btn("secondary", "sm")} onClick={onRetry} disabled={loading}>
                Try again
              </button>
            }
          >
            Couldn’t refresh this list: {error}
          </Alert>
        </div>
      )}
      <JobTable jobs={jobs} />
    </>
  );
}

function JobTable({ jobs }: { jobs: JobResponse[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left whitespace-nowrap">
        <thead className="bg-slate-50/70">
          <tr>
            <th className={headCell}>Source</th>
            <th className={headCell}>Status</th>
            <th className={`${headCell} ${hideOnMobile}`}>Type</th>
            <th className={`${headCell} ${hideOnMobile}`}>Created</th>
            <th className={headCell}>
              <span className="sr-only">Details</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {jobs.map((job) => (
            <tr key={job.id} className="group relative transition-colors hover:bg-brand-50/40">
              <td className={bodyCell}>
                <Link
                  className="flex items-center gap-3 after:absolute after:inset-0 focus-visible:outline-none"
                  href={`/scrapes/${job.id}`}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 transition-colors group-hover:bg-white group-hover:text-brand-600 group-hover:ring-1 group-hover:ring-brand-100 max-md:hidden">
                    <Icon name={kindIcon(job.kind)} size={17} />
                  </span>
                  <span className="min-w-0">
                    <strong className="block max-w-[280px] truncate text-[13px] font-medium text-slate-900 max-md:max-w-[150px]">
                      {job.title || job.fileName || safeHostname(job.url)}
                    </strong>
                    <small className="block max-w-[280px] truncate text-xs text-slate-400 max-md:max-w-[150px]">
                      {job.kind === "upload" && job.fileSize !== null
                        ? `${job.fileName} · ${fileSize(job.fileSize)}`
                        : job.url}
                    </small>
                  </span>
                </Link>
              </td>
              <td className={bodyCell}>
                <Status status={job.status} />
              </td>
              <td className={`${bodyCell} ${hideOnMobile} text-slate-500`}>{kindLabel(job.kind)}</td>
              <td className={`${bodyCell} ${hideOnMobile} text-slate-500`}>{date(job.createdAt)}</td>
              <td className={`${bodyCell} text-right`}>
                <Icon
                  name="chevron"
                  size={16}
                  className="text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-500"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
