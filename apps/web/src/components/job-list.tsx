"use client";
import Link from "next/link";
import { Job, date } from "@/lib/client";
import { Icon } from "./icon";

function safeHostname(rawUrl: string) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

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
        <span className="spinner" />
        <p style={{ marginTop: 12 }}>Loading your scrapes…</p>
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
                    <Icon name={job.kind === "crawl" ? "globe" : "files"} size={17} />
                  </span>
                  <span>
                    <strong>{job.title || safeHostname(job.url)}</strong>
                    <small>{job.url}</small>
                  </span>
                </Link>
              </td>
              <td>
                <Status status={job.status} />
              </td>
              <td className="table-muted">
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </td>
              <td className="table-muted">{date(job.createdAt)}</td>
              <td>
                <Link
                  className="row-arrow"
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
