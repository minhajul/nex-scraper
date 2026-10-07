"use client";
import Link from "next/link";
import { Job, date } from "@/lib/client";
import { Icon } from "./icon";

export function Status({ status }: { status: Job["status"] }) {
  return (
    <span className={`badge ${status}`}>
      <span className="status-dot" />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}
export function JobList({ jobs, loading }: { jobs: Job[]; loading: boolean }) {
  if (loading && jobs.length === 0)
    return (
      <div className="empty" role="status">
        Loading your scrapes…
      </div>
    );
  if (!jobs.length)
    return (
      <div className="empty">
        <span className="empty-icon">
          <Icon name="files" size={28} />
        </span>
        <h3>Your collection starts here</h3>
        <p>Submit a URL and your scrapes will appear here.</p>
        <Link className="text-link" href="/dashboard">
          Create a scrape <Icon name="arrow" size={16} />
        </Link>
      </div>
    );
  return (
    <div className="table-scroll">
      <table className="job-table">
        <thead>
          <tr>
            <th>Source</th>
            <th>Status</th>
            <th>Type</th>
            <th>Created</th>
            <th>
              <span className="sr-only">Details</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id}>
              <td>
                <Link className="job-source" href={`/scrapes/${job.id}`}>
                  <span className="source-icon">
                    <Icon name="globe" size={18} />
                  </span>
                  <span>
                    <strong>{job.title || new URL(job.url).hostname}</strong>
                    <small>{job.url}</small>
                  </span>
                </Link>
              </td>
              <td>
                <Status status={job.status} />
              </td>
              <td className="table-muted">
                {job.kind === "crawl" ? "Website" : "Page"}
              </td>
              <td className="table-muted">{date(job.createdAt)}</td>
              <td>
                <Link
                  className="row-arrow"
                  href={`/scrapes/${job.id}`}
                  aria-label={`View scrape ${job.url}`}
                >
                  <Icon name="arrow" size={18} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
