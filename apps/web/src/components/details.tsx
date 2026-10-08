"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active, date, storageLabel } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import { Icon } from "./icon";
import { Status } from "./job-list";

export function Details({ id }: { id: string }) {
  const router = useRouter();
  const capabilities = useCapabilities();
  const searchEnabled = capabilities.search.enabled;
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
  const lineCount = markdown ? markdown.split("\n").length : 0;
  const charCount = markdown ? markdown.length : 0;

  return (
    <>
      <Link className="back-link" href="/scrapes">
        ← Back to all scrapes
      </Link>

      <div className="page-heading">
        <div>
          <span className="eyebrow">SCRAPE DETAILS</span>
          <h1>{job?.title || "Scrape Details"}</h1>
          {job?.url && (
            <p className="detail-url">
              <a href={job.url} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--muted)" }}>
                {job.url} <Icon name="external" size={14} />
              </a>
            </p>
          )}
        </div>
        {job && <Status status={job.status} />}
      </div>

      {error && (
        <div className="notice error" role="alert">
          <Icon name="retry" size={16} /> {error}{" "}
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
          <span className="spinner" />
          <p style={{ marginTop: 12 }}>Loading scrape details…</p>
        </div>
      )}

      {job && (
        <>
          <div className="detail-stats">
            <div className="panel">
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Icon name={job.kind === "crawl" ? "globe" : "files"} size={14} /> Collection type
              </span>
              <strong>
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </strong>
            </div>
            <div className="panel">
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Icon name="files" size={14} /> Pages collected
              </span>
              <strong>
                {job.pageCount}
                {job.pageTotal > 0 ? ` / ${job.pageTotal}` : ""}
              </strong>
            </div>
            <div className="panel">
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Icon name="database" size={14} /> Stored size
              </span>
              <strong>
                {job.sizeBytes === null
                  ? "—"
                  : `${(job.sizeBytes / 1024).toFixed(1)} KB`}
              </strong>
            </div>
            <div className="panel">
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Icon name="clock" size={14} /> Created
              </span>
              <strong>{date(job.createdAt)}</strong>
            </div>
          </div>

          {active(job) && (
            <div className="notice progress" role="status">
              <span className="spinner" />
              <div>
                <strong>
                  {job.status === "queued"
                    ? "Your scrape is waiting in the queue."
                    : "Extracting content…"}
                </strong>
                <p>
                  This page updates on its own. The Markdown is saved to{" "}
                  {storageLabel(capabilities)}
                  {searchEnabled && " and indexed for AI search"} when it’s
                  ready.
                </p>
              </div>
            </div>
          )}

          {job.status === "failed" && (
            <div className="failure-panel">
              <div>
                <h2>This scrape didn’t finish</h2>
                <p>{job.error || "The scrape could not be completed."}</p>
                <small>
                  Retrying starts a new scrape and keeps this one in your
                  history.
                </small>
              </div>
              <button className="button dark" onClick={retry} disabled={busy}>
                <Icon name="retry" size={16} />
                {busy ? "Retrying…" : "Retry scrape"}
              </button>
            </div>
          )}

          {job.warning && <p className="notice warning">{job.warning}</p>}

          <section className="panel">
            <div className="panel-heading">
              <div className="panel-title-group">
                <h2>Markdown</h2>
                <span className="subtle">
                  {markdown !== null
                    ? `${lineCount.toLocaleString()} lines • ${charCount.toLocaleString()} characters`
                    : "Clean Markdown, ready to read, copy or download"}
                </span>
              </div>
              {markdown !== null && (
                <div className="content-actions">
                  {searchEnabled && (
                    <Link
                      href="/dashboard#search"
                      className="button secondary small"
                      title="Ask questions about your scrapes"
                    >
                      <Icon name="sparkles" size={15} /> Ask AI
                    </Link>
                  )}
                  <button className="button secondary small" onClick={copy}>
                    <Icon name={copied ? "check" : "copy"} size={15} />
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a
                    className="button secondary small"
                    href={`/api/scrape/${id}/content?download=1`}
                  >
                    <Icon name="download" size={15} />
                    Download
                  </a>
                </div>
              )}
            </div>

            {contentError && (
              <p className="notice error" role="alert">
                <Icon name="retry" size={16} /> {contentError}{" "}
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
                    ? "Loading content…"
                    : "Extracted markdown will display here once scraping completes."}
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
