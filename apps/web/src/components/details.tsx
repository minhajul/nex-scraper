"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active, date } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import { Icon } from "./icon";
import { Status } from "./job-list";
import {
  alert,
  btn,
  card,
  cardDescription,
  cardHeader,
  cardTitle,
  emptyState,
  iconTile,
  loader,
  pageTitle,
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

  const stat = `${card} px-5 py-4 max-md:px-4 max-md:py-3.5`;
  const statLabel = "flex items-center gap-1.5 text-xs text-slate-500";
  const statValue = "mt-1.5 block text-[15px] font-semibold text-slate-900 max-md:text-sm";
  const toolbarButton = `${btn("secondary", "sm")} max-md:w-8 max-md:px-0`;
  const toolbarLabel = "max-md:sr-only";

  return (
    <>
      <Link
        className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:text-slate-900"
        href="/scrapes"
      >
        <Icon name="back" size={15} /> All scrapes
      </Link>

      <div className="mb-8 flex items-start justify-between gap-6 max-sm:flex-col max-sm:gap-3">
        <div className="min-w-0">
          <h1 className={`${pageTitle} wrap-anywhere`}>
            {job?.title || "Scrape details"}
          </h1>
          {job?.url && (
            <a
              className="mt-2 inline-flex items-center gap-1.5 text-sm wrap-anywhere text-slate-500 transition-colors hover:text-brand-600"
              href={job.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {job.url} <Icon name="external" size={14} />
            </a>
          )}
        </div>
        {job && <Status status={job.status} className="mt-1.5" />}
      </div>

      {error && (
        <div className={`${alert("error")} mb-6 items-center`} role="alert">
          <Icon name="alert" size={16} />
          <span className="flex-1">{error}</span>
          <button
            className={btn("secondary", "sm")}
            onClick={() => setVersion((v) => v + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!job && !error && (
        <div className={`${card} ${emptyState}`} role="status">
          <span className={`${loader} size-5 text-brand-500`} />
          <p className="mt-3 text-[13px] text-slate-500">Loading scrape details…</p>
        </div>
      )}

      {job && (
        <>
          <div className="mb-6 grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-md:gap-3">
            <div className={stat}>
              <span className={statLabel}>
                <Icon name={job.kind === "crawl" ? "globe" : "files"} size={14} /> Collection type
              </span>
              <strong className={statValue}>
                {job.kind === "crawl" ? "Website crawl" : "Single page"}
              </strong>
            </div>
            <div className={stat}>
              <span className={statLabel}>
                <Icon name="files" size={14} /> Pages collected
              </span>
              <strong className={statValue}>
                {job.pageCount}
                {job.pageTotal > 0 && (
                  <span className="font-normal text-slate-400"> / {job.pageTotal}</span>
                )}
              </strong>
            </div>
            <div className={stat}>
              <span className={statLabel}>
                <Icon name="database" size={14} /> Stored size
              </span>
              <strong className={statValue}>
                {job.sizeBytes === null
                  ? "—"
                  : `${(job.sizeBytes / 1024).toFixed(1)} KB`}
              </strong>
            </div>
            <div className={stat}>
              <span className={statLabel}>
                <Icon name="clock" size={14} /> Created
              </span>
              <strong className={statValue}>{date(job.createdAt)}</strong>
            </div>
          </div>

          {active(job) && (
            <div className={`${alert("info")} mb-6 items-center`} role="status">
              <span className={`${loader} size-5 text-brand-500`} />
              <div>
                <strong className="font-semibold">
                  {job.status === "queued"
                    ? "Your scrape is waiting in the queue."
                    : "Extracting content…"}
                </strong>
                <p className="mt-0.5 text-xs text-brand-700/80">
                  This page updates on its own. The Markdown is saved to your
                  library{searchEnabled && " and indexed for AI search"} when
                  it’s ready.
                </p>
              </div>
            </div>
          )}

          {job.status === "failed" && (
            <div className="mb-6 flex items-center justify-between gap-6 rounded-2xl bg-rose-50/70 p-6 ring-1 ring-rose-200/70 max-md:flex-col max-md:items-start max-md:p-5">
              <div className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-rose-500 ring-1 ring-rose-200">
                  <Icon name="alert" size={18} />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-rose-900">
                    This scrape didn’t finish
                  </h2>
                  <p className="mt-1 text-[13px] wrap-anywhere text-rose-700">
                    {job.error || "The scrape could not be completed."}
                  </p>
                  <p className="mt-2 text-xs text-rose-600/80">
                    Retrying starts a new scrape and keeps this one in your
                    history.
                  </p>
                </div>
              </div>
              <button className={btn("primary")} onClick={retry} disabled={busy}>
                <Icon name="retry" size={16} />
                {busy ? "Retrying…" : "Retry scrape"}
              </button>
            </div>
          )}

          {job.warning && (
            <p className={`${alert("warning")} mb-6`}>
              <Icon name="alert" size={16} className="mt-0.5" /> {job.warning}
            </p>
          )}

          <section className={`${card} mb-6 overflow-hidden`}>
            <div className={cardHeader}>
              <div>
                <h2 className={cardTitle}>Markdown</h2>
                <p className={cardDescription}>
                  {markdown !== null
                    ? `${lineCount.toLocaleString()} lines · ${charCount.toLocaleString()} characters`
                    : "Clean Markdown, ready to read, copy or download"}
                </p>
              </div>
              {markdown !== null && (
                <div className="flex gap-2">
                  {searchEnabled && (
                    <Link
                      href="/dashboard#search"
                      className={toolbarButton}
                      title="Ask questions about your scrapes"
                    >
                      <Icon name="sparkles" size={15} />
                      <span className={toolbarLabel}>Ask AI</span>
                    </Link>
                  )}
                  <button className={toolbarButton} onClick={copy} title="Copy Markdown">
                    <Icon name={copied ? "check" : "copy"} size={15} />
                    <span className={toolbarLabel}>{copied ? "Copied" : "Copy"}</span>
                  </button>
                  <a
                    className={`${btn("primary", "sm")} max-md:w-8 max-md:px-0`}
                    href={`/api/scrape/${id}/content?download=1`}
                    title="Download Markdown"
                  >
                    <Icon name="download" size={15} />
                    <span className={toolbarLabel}>Download</span>
                  </a>
                </div>
              )}
            </div>

            {contentError && (
              <div className="px-6 pt-5 max-sm:px-4">
                <p className={`${alert("error")} items-center`} role="alert">
                  <Icon name="alert" size={16} />
                  <span className="flex-1">{contentError}</span>
                  <button
                    className={btn("secondary", "sm")}
                    onClick={() => setVersion((v) => v + 1)}
                  >
                    Reload content
                  </button>
                </p>
              </div>
            )}

            {markdown !== null ? (
              <pre className="max-h-[650px] overflow-auto bg-slate-50/60 px-6 py-5 font-mono text-[12.5px] leading-[1.8] whitespace-pre-wrap wrap-anywhere text-slate-700 max-md:px-4 max-md:text-xs">
                {markdown}
              </pre>
            ) : (
              <div className={emptyState}>
                <span className={`${iconTile} size-12`}>
                  <Icon name="files" size={22} />
                </span>
                <p className="mt-4 text-[13px] text-slate-500">
                  {job.status === "completed"
                    ? "Loading content…"
                    : "Extracted Markdown will appear here once scraping completes."}
                </p>
              </div>
            )}
          </section>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-400">
            <span>
              Job ID{" "}
              <code className="ml-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-slate-500">
                {job.id}
              </code>
            </span>
            <span>Attempts: {job.attempts}</span>
            {job.finishedAt && <span>Finished {date(job.finishedAt)}</span>}
          </div>
        </>
      )}
    </>
  );
}
