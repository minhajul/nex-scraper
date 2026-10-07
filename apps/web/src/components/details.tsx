"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active, date } from "@/lib/client";
import { Icon } from "./icon";
import { Status } from "./job-list";

export function Details({ id }: { id: string }) {
  const router = useRouter();
  const [job, setJob] = useState<Job | null>(null);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [contentError, setContentError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setError("");
    setJob(null);
    setMarkdown(null);
    setContentError("");
    async function load() {
      try {
        const result = await api<Job>(`scrape/${id}`);
        if (cancelled) return;
        setJob(result);
        setError("");
        if (active(result)) timer = setTimeout(load, 2500);
        if (result.status === "completed") {
          try {
            const content = await api<{ markdown: string }>(
              `scrape/${id}/content`,
            );
            if (!cancelled) setMarkdown(content.markdown);
          } catch (error) {
            if (!cancelled) setContentError((error as Error).message);
          }
        }
      } catch (error) {
        if (!cancelled) setError((error as Error).message);
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, version]);
  async function retry() {
    setBusy(true);
    setError("");
    try {
      const result = await api<Job>(`scrape/${id}/retry`, { method: "POST" });
      router.push(`/scrapes/${result.id}`);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown || "");
      setCopied(true);
    } catch {
      setContentError("Unable to copy. You can download the Markdown instead.");
    }
  }
  return (
    <>
      <Link className="back-link" href="/scrapes">
        ← All scrapes
      </Link>
      <div className="page-heading">
        <div>
          <span className="eyebrow">SCRAPE DETAILS</span>
          <h1>{job?.title || "Your scrape"}</h1>
          <p className="detail-url">{job?.url || "Loading the source…"}</p>
        </div>
        {job && <Status status={job.status} />}
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}{" "}
          <button
            className="text-link"
            onClick={() => setVersion((v) => v + 1)}
          >
            Try again
          </button>
        </div>
      )}
      {!job && !error && (
        <div className="panel empty" role="status">
          Loading scrape details…
        </div>
      )}
      {job && (
        <>
          <div className="detail-stats">
            <div className="panel">
              <span>Collection type</span>
              <strong>
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </strong>
            </div>
            <div className="panel">
              <span>Pages collected</span>
              <strong>
                {job.pageCount}
                {job.pageTotal > 0 ? ` / ${job.pageTotal}` : ""}
              </strong>
            </div>
            <div className="panel">
              <span>Content size</span>
              <strong>
                {job.sizeBytes === null
                  ? "—"
                  : `${(job.sizeBytes / 1024).toFixed(1)} KB`}
              </strong>
            </div>
            <div className="panel">
              <span>Created</span>
              <strong>{date(job.createdAt)}</strong>
            </div>
          </div>
          {active(job) && (
            <div className="notice progress" role="status">
              <span className="spinner" />
              <div>
                <strong>
                  {job.status === "queued"
                    ? "Your scrape is in the queue."
                    : "Collecting your content…"}
                </strong>
                <p>
                  This page updates automatically.{" "}
                  {job.kind === "crawl"
                    ? "Website crawls can take several minutes."
                    : "You can leave and come back anytime."}
                </p>
              </div>
            </div>
          )}
          {job.status === "failed" && (
            <div className="failure-panel">
              <div>
                <h2>This scrape needs another try.</h2>
                <p>{job.error || "The scrape could not be completed."}</p>
                <small>
                  Retry creates a new job and keeps this attempt in your
                  history.
                </small>
              </div>
              <button className="button dark" onClick={retry} disabled={busy}>
                <Icon name="retry" size={18} />
                {busy ? "Retrying…" : "Retry scrape"}
              </button>
            </div>
          )}
          {job.warning && <p className="notice warning">{job.warning}</p>}
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Scraped content</h2>
                <span className="subtle">Clean Markdown, ready to use</span>
              </div>
              {markdown !== null && (
                <div className="content-actions">
                  <button className="button secondary small" onClick={copy}>
                    <Icon name="copy" size={16} />
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a
                    className="button secondary small"
                    href={`/api/scrape/${id}/content?download=1`}
                  >
                    <Icon name="download" size={16} />
                    Download
                  </a>
                </div>
              )}
            </div>
            {contentError && (
              <p className="notice error" role="alert">
                {contentError}{" "}
                <button
                  className="text-link"
                  onClick={() => setVersion((v) => v + 1)}
                >
                  Reload content
                </button>
              </p>
            )}
            {markdown !== null ? (
              <pre className="markdown">{markdown}</pre>
            ) : (
              <div className="empty">
                <Icon name="files" size={28} />
                <p>
                  {job.status === "completed"
                    ? "Loading saved content…"
                    : "Your content will appear here when the scrape completes."}
                </p>
              </div>
            )}
          </section>
          <div className="job-meta">
            <span>
              Job ID <code>{job.id}</code>
            </span>
            <span>Attempts: {job.attempts}</span>
            {job.finishedAt && <span>Finished {date(job.finishedAt)}</span>}
          </div>
        </>
      )}
    </>
  );
}
