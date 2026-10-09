"use client";
import Link from "next/link";
import { Job, date } from "@/lib/client";
import { Icon } from "./icon";
import { emptyState, iconTile, link, loader, status } from "./ui";

function safeHostname(rawUrl: string) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

const STATUS_DOT: Record<Job["status"], string> = {
  completed: "bg-emerald-500",
  running: "bg-sky-500 animate-pulse-dot",
  queued: "bg-amber-500",
  failed: "bg-rose-500",
};

export function Status({
  status: value,
  className = "",
}: {
  status: Job["status"];
  className?: string;
}) {
  return (
    <span className={`${status(value)} ${className}`}>
      <span className={`size-1.5 rounded-full ${STATUS_DOT[value]}`} />
      {value.charAt(0).toUpperCase() + value.slice(1)}
    </span>
  );
}

const headCell =
  "px-4 py-3 text-xs font-medium text-slate-500 first:pl-6 last:pr-6 max-md:first:pl-4 max-md:last:pr-4";
const bodyCell =
  "px-4 py-3.5 text-[13px] first:pl-6 last:pr-6 max-md:first:pl-4 max-md:last:pr-4";
const hideOnMobile = "max-md:hidden";

export function JobList({ jobs, loading }: { jobs: Job[]; loading: boolean }) {
  if (loading && jobs.length === 0)
    return (
      <div className={emptyState} role="status">
        <span className={`${loader} size-5 text-brand-500`} />
        <p className="mt-3 text-[13px] text-slate-500">Loading your scrapes…</p>
      </div>
    );
  if (!jobs.length)
    return (
      <div className={emptyState}>
        <span className={`${iconTile} size-12`}>
          <Icon name="files" size={22} />
        </span>
        <h3 className="mt-4 text-[15px] font-semibold">
          Your collection starts here
        </h3>
        <p className="mt-1 mb-4 text-[13px] text-slate-500">
          Submit a URL and your scrapes will appear here.
        </p>
        <Link className={link} href="/dashboard">
          Create a scrape <Icon name="arrow" size={16} />
        </Link>
      </div>
    );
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
            <tr
              key={job.id}
              className="group relative transition-colors hover:bg-brand-50/40"
            >
              <td className={bodyCell}>
                <Link
                  className="flex items-center gap-3 after:absolute after:inset-0 focus-visible:outline-none"
                  href={`/scrapes/${job.id}`}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 transition-colors group-hover:bg-white group-hover:text-brand-600 group-hover:ring-1 group-hover:ring-brand-100 max-md:hidden">
                    <Icon name={job.kind === "crawl" ? "globe" : "files"} size={17} />
                  </span>
                  <span className="min-w-0">
                    <strong className="block max-w-[280px] truncate text-[13px] font-medium text-slate-900 max-md:max-w-[150px]">
                      {job.title || safeHostname(job.url)}
                    </strong>
                    <small className="block max-w-[280px] truncate text-xs text-slate-400 max-md:max-w-[150px]">
                      {job.url}
                    </small>
                  </span>
                </Link>
              </td>
              <td className={bodyCell}>
                <Status status={job.status} />
              </td>
              <td className={`${bodyCell} ${hideOnMobile} text-slate-500`}>
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </td>
              <td className={`${bodyCell} ${hideOnMobile} text-slate-500`}>
                {date(job.createdAt)}
              </td>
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
