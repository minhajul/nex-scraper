"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active, date } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import { Icon } from "./icon";
import { Status } from "./job-list";
import {
  button,
  empty,
  emptyText,
  eyebrow,
  notice,
  pageHeading,
  pageTitle,
  panel,
  panelHeading,
  panelTitle,
  panelTitleGroup,
  spinner,
  subtle,
  textLink,
} from "./ui";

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

  const statPanel = `${panel} px-5 py-4.5 max-md:mb-3.75 max-md:p-3.75`;
  const statLabel = "mb-1.5 flex items-center gap-1.5 text-10 text-sage-500";
  const statValue = "text-13 font-semibold max-md:text-12";
  const toolbarButton = `${button("secondary", "none")} gap-2 rounded-7 px-3.25 py-1.75 text-[12.5px] max-md:p-2.5 max-md:text-[0px]`;

  return (
    <>
      <Link className="mb-5.25 inline-block text-12 text-sage-500" href="/scrapes">
        ← Back to all scrapes
      </Link>

      <div className={pageHeading}>
        <div>
          <span className={eyebrow}>SCRAPE DETAILS</span>
          <h1 className={pageTitle}>{job?.title || "Scrape Details"}</h1>
          {job?.url && (
            <p className="text-13 wrap-anywhere">
              <a
                className="inline-flex items-center gap-1.5 text-slate-500"
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {job.url} <Icon name="external" size={14} />
              </a>
            </p>
          )}
        </div>
        {job && <Status status={job.status} />}
      </div>

      {error && (
        <div className={notice("error")} role="alert">
          <Icon name="retry" size={16} /> {error}{" "}
          <button
            className={`${textLink} ml-3`}
            onClick={() => setVersion((v) => v + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!job && !error && (
        <div className={`${panel} ${empty}`} role="status">
          <span className={spinner} />
          <p className="mt-3 mb-4 text-12">Loading scrape details…</p>
        </div>
      )}

      {job && (
        <>
          <div className="grid grid-cols-4 gap-3.75 max-lg:grid-cols-2 max-md:gap-2.5">
            <div className={statPanel}>
              <span className={statLabel}>
                <Icon name={job.kind === "crawl" ? "globe" : "files"} size={14} /> Collection type
              </span>
              <strong className={statValue}>
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </strong>
            </div>
            <div className={statPanel}>
              <span className={statLabel}>
                <Icon name="files" size={14} /> Pages collected
              </span>
              <strong className={statValue}>
                {job.pageCount}
                {job.pageTotal > 0 ? ` / ${job.pageTotal}` : ""}
              </strong>
            </div>
            <div className={statPanel}>
              <span className={statLabel}>
                <Icon name="database" size={14} /> Stored size
              </span>
              <strong className={statValue}>
                {job.sizeBytes === null
                  ? "—"
                  : `${(job.sizeBytes / 1024).toFixed(1)} KB`}
              </strong>
            </div>
            <div className={statPanel}>
              <span className={statLabel}>
                <Icon name="clock" size={14} /> Created
              </span>
              <strong className={statValue}>{date(job.createdAt)}</strong>
            </div>
          </div>

          {active(job) && (
            <div className={notice("progress")} role="status">
              <span className={spinner} />
              <div>
                <strong>
                  {job.status === "queued"
                    ? "Your scrape is waiting in the queue."
                    : "Extracting content…"}
                </strong>
                <p className="mt-0.75 text-11 text-sage-500">
                  This page updates on its own. The Markdown is saved to
                  Cloudflare R2
                  {searchEnabled && " and indexed for AI search"} when it’s
                  ready.
                </p>
              </div>
            </div>
          )}

          {job.status === "failed" && (
            <div className="mb-6.25 flex items-center justify-between gap-6.25 rounded-11 border border-rose-200 bg-rose-50 p-6.25 max-md:flex-col max-md:items-start max-md:p-5">
              <div>
                <h2 className="text-17 text-rose-600">This scrape didn’t finish</h2>
                <p className="mt-2.25 text-12 wrap-anywhere text-rose-400">
                  {job.error || "The scrape could not be completed."}
                </p>
                <small className="mt-3 block text-10 text-rose-400">
                  Retrying starts a new scrape and keeps this one in your
                  history.
                </small>
              </div>
              <button
                className={`${button("dark")} shrink-0`}
                onClick={retry}
                disabled={busy}
              >
                <Icon name="retry" size={16} />
                {busy ? "Retrying…" : "Retry scrape"}
              </button>
            </div>
          )}

          {job.warning && <p className={notice("warning")}>{job.warning}</p>}

          <section className={panel}>
            <div className={panelHeading}>
              <div className={panelTitleGroup}>
                <h2 className={panelTitle}>Markdown</h2>
                <span className={subtle}>
                  {markdown !== null
                    ? `${lineCount.toLocaleString()} lines • ${charCount.toLocaleString()} characters`
                    : "Clean Markdown, ready to read, copy or download"}
                </span>
              </div>
              {markdown !== null && (
                <div className="flex gap-2 max-md:gap-1.25">
                  {searchEnabled && (
                    <Link
                      href="/dashboard#search"
                      className={toolbarButton}
                      title="Ask questions about your scrapes"
                    >
                      <Icon name="sparkles" size={15} className="max-md:w-[17px]" /> Ask AI
                    </Link>
                  )}
                  <button className={toolbarButton} onClick={copy}>
                    <Icon
                      name={copied ? "check" : "copy"}
                      size={15}
                      className="max-md:w-[17px]"
                    />
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <a
                    className={toolbarButton}
                    href={`/api/scrape/${id}/content?download=1`}
                  >
                    <Icon name="download" size={15} className="max-md:w-[17px]" />
                    Download
                  </a>
                </div>
              )}
            </div>

            {contentError && (
              <p className={`${notice("error")} mx-6.25`} role="alert">
                <Icon name="retry" size={16} /> {contentError}{" "}
                <button
                  className={`${textLink} ml-3`}
                  onClick={() => setVersion((v) => v + 1)}
                >
                  Reload content
                </button>
              </p>
            )}

            {markdown !== null ? (
              <pre className="m-0 max-h-[650px] overflow-auto bg-white p-6.25 font-mono text-12 leading-[1.9] whitespace-pre-wrap wrap-anywhere text-sage-800 max-md:p-5 max-md:text-11">
                {markdown}
              </pre>
            ) : (
              <div className={empty}>
                <Icon name="files" size={28} />
                <p className={emptyText}>
                  {job.status === "completed"
                    ? "Loading content…"
                    : "Extracted markdown will display here once scraping completes."}
                </p>
              </div>
            )}
          </section>

          <div className="flex flex-wrap gap-5 text-9 text-sage-450">
            <span>
              Job ID <code className="ml-1.25 text-9 text-moss-400">{job.id}</code>
            </span>
            <span>Attempts: {job.attempts}</span>
            {job.finishedAt && <span>Finished {date(job.finishedAt)}</span>}
          </div>
        </>
      )}
    </>
  );
}
