"use client";
import Link from "next/link";
import { Job, date } from "@/lib/client";
import { Icon } from "./icon";
import { badge, empty, emptyText, spinner, statusDot, textLink } from "./ui";

function safeHostname(rawUrl: string) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

export function Status({
  status,
  className = "",
}: {
  status: Job["status"];
  className?: string;
}) {
  return (
    <span className={`${badge(status)} ${className}`}>
      <span
        className={`${statusDot} ${status === "running" ? "animate-pulse-dot" : ""}`}
      />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

const cell = "px-5 max-lg:px-3.5";
const firstCell = "pl-6.25 pr-5 max-lg:pr-3.5 max-md:pl-5";
const headCell =
  "bg-sage-50 py-3 text-11 font-medium tracking-[0.04em] text-sage-500";
const bodyCell = "border-t border-sage-150 py-4 text-12";
const hideOnMobile = "max-md:hidden";

export function JobList({ jobs, loading }: { jobs: Job[]; loading: boolean }) {
  if (loading && jobs.length === 0)
    return (
      <div className={empty} role="status">
        <span className={spinner} />
        <p className="mt-3 mb-4 text-12">Loading your scrapes…</p>
      </div>
    );
  if (!jobs.length)
    return (
      <div className={empty}>
        <span className="mx-auto grid size-14.5 place-items-center rounded-15 bg-sage-100 text-moss-400">
          <Icon name="files" size={28} />
        </span>
        <h3 className="mt-3 mb-1.5 text-16 text-sage-800">
          Your collection starts here
        </h3>
        <p className={emptyText}>
          Submit a URL and your scrapes will appear here.
        </p>
        <Link className={textLink} href="/dashboard">
          Create a scrape <Icon name="arrow" size={16} />
        </Link>
      </div>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left whitespace-nowrap">
        <thead>
          <tr>
            <th className={`${headCell} ${firstCell}`}>Source</th>
            <th className={`${headCell} ${cell}`}>Status</th>
            <th className={`${headCell} ${cell} ${hideOnMobile}`}>Type</th>
            <th className={`${headCell} ${cell} ${hideOnMobile}`}>Created</th>
            <th className={`${headCell} ${cell}`}>
              <span className="sr-only">Details</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id} className="hover:bg-sage-50">
              <td className={`${bodyCell} ${firstCell} max-md:pr-2.5`}>
                <Link
                  className="flex items-center gap-3"
                  href={`/scrapes/${job.id}`}
                >
                  <span className="grid size-8.5 shrink-0 place-items-center rounded-8 bg-sage-100 text-moss-400 max-md:hidden">
                    <Icon name={job.kind === "crawl" ? "globe" : "files"} size={17} />
                  </span>
                  <span>
                    <strong className="block max-w-[250px] overflow-hidden text-12 font-semibold text-ellipsis max-md:max-w-[145px]">
                      {job.title || safeHostname(job.url)}
                    </strong>
                    <small className="block max-w-[250px] overflow-hidden text-11 text-ellipsis text-sage-450 max-md:max-w-[145px]">
                      {job.url}
                    </small>
                  </span>
                </Link>
              </td>
              <td className={`${bodyCell} ${cell} max-md:px-2.5`}>
                <Status
                  status={job.status}
                  className="max-md:px-1.75 max-md:py-1 max-md:text-10"
                />
              </td>
              <td className={`${bodyCell} ${cell} ${hideOnMobile} text-sage-450`}>
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </td>
              <td className={`${bodyCell} ${cell} ${hideOnMobile} text-sage-450`}>
                {date(job.createdAt)}
              </td>
              <td className={`${bodyCell} ${cell} max-md:px-2.5`}>
                <Link
                  className="text-moss-400"
                  href={`/scrapes/${job.id}`}
                  aria-label={`View scrape ${job.url}`}
                >
                  <Icon name="arrow" size={16} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
