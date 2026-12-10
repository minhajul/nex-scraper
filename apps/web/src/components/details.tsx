"use client";
import type { JobAccepted, JobContent, JobResponse } from "@nex/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { active, api, date, fileSize, kindIcon, kindLabel } from "@/lib/client";
import { usePolled } from "@/lib/use-polled";
import { MarkdownDocument } from "./ask/markdown";
import { useCapabilities } from "./capabilities";
import { ConfirmDialog } from "./confirm-dialog";
import { Alert, EmptyState, Loading } from "./feedback";
import { Icon } from "./icon";
import { Status } from "./job-list";
import {
  alert,
  backLink,
  btn,
  card,
  cardDescription,
  cardHeader,
  cardTitle,
  iconTile,
  inlineCode,
  pageLoader,
  pageTitle,
  segment,
  segmented,
} from "./ui";

/** A scrape's page. `initialJob` is the job as the server loaded it, when it could. */
export function Details({ id, initialJob }: { id: string; initialJob?: JobResponse }) {
  const router = useRouter();
  const capabilities = useCapabilities();
  const searchEnabled = capabilities.search.enabled;
  const answersEnabled = capabilities.search.model !== null;
  // After a failed load the last loaded job stays on screen under the error, and loading is retried.
  const {
    data: job,
    error: loadError,
    loading,
    retry: retryLoad,
  } = usePolled(() => api<JobResponse>(`scrape/${id}`), active, [id], initialJob);
  // The Markdown, once the job has completed.
  const completed = job?.status === "completed";
  const {
    data: content,
    error: contentError,
    loading: contentLoading,
    retry: retryContent,
  } = usePolled(
    () => (completed ? api<JobContent>(`scrape/${id}/content`) : Promise.resolve(null)),
    () => false,
    [id, completed],
  );
  const markdown = content?.markdown ?? null;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  // Scraped Markdown, rendered or as plain text.
  const [view, setView] = useState<"preview" | "raw">("preview");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Says when the job moves on (queued, running, done or failed), for screen readers.
  const [announcement, setAnnouncement] = useState("");
  const status = job?.status;
  const lastStatus = useRef(status);
  useEffect(() => {
    if (!status) return;
    if (lastStatus.current && lastStatus.current !== status) setAnnouncement(statusMessage(status));
    lastStatus.current = status;
  }, [status]);

  async function remove() {
    setConfirmingDelete(false);
    setDeleting(true);
    setDeleteError("");
    try {
      await api(`scrape/${id}`, { method: "DELETE" });
      router.push("/scrapes");
    } catch (err) {
      setDeleteError((err as Error).message);
      setDeleting(false);
    }
  }
  async function retry() {
    setBusy(true);
    setError("");
    try {
      const result = await api<JobAccepted>(`scrape/${id}/retry`, { method: "POST" });
      router.push(`/scrapes/${result.id}`);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(markdown || "");
      setCopied(true);
    } catch {
      setCopyError("Unable to copy. You can download the Markdown instead.");
    }
  }
  // Counted once per page of Markdown, not on every render.
  const { lineCount, charCount } = useMemo(
    () => ({ lineCount: markdown ? markdown.split("\n").length : 0, charCount: markdown?.length ?? 0 }),
    [markdown],
  );

  const toolbarLabel = "max-md:sr-only";
  const jobName = job ? job.title || job.fileName || job.url : "";
  const chatNoun = job?.kind === "crawl" ? "website" : job?.kind === "upload" ? "file" : "page";

  return (
    <>
      <p className="sr-only" role="status">
        {announcement}
      </p>

      <Link className={`${backLink} mb-6`} href="/scrapes">
        <Icon name="back" size={15} /> All scrapes
      </Link>

      <div className="mb-8 flex items-start justify-between gap-6 max-sm:flex-col max-sm:gap-3">
        <div className="min-w-0">
          <h1 className={`${pageTitle} wrap-anywhere`}>{job?.title || job?.fileName || "Scrape details"}</h1>
          {job?.kind === "upload" ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm wrap-anywhere text-slate-500">
              <Icon name="upload" size={14} />
              {/* The title is usually the file name already; don't repeat it. */}
              {job.title && job.title !== job.fileName ? job.fileName : "Uploaded file"}
              {job.fileSize !== null && <span className="text-slate-500">· File size {fileSize(job.fileSize)}</span>}
            </p>
          ) : (
            job?.url && (
              <a
                className="mt-2 inline-flex items-center gap-1.5 text-sm wrap-anywhere text-slate-500 transition-colors hover:text-brand-600"
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {job.url} <Icon name="external" size={14} />
              </a>
            )
          )}
        </div>
        {job && <Status status={job.status} className="mt-1.5" />}
      </div>

      {(error || loadError) && (
        <Alert className="mb-6" onRetry={error ? undefined : retryLoad} retrying={loading}>
          {error || loadError}
        </Alert>
      )}

      {!job && !error && !loadError && (
        <div className={card}>
          <Loading label="Loading scrape details…" />
        </div>
      )}

      {job && (
        <>
          <dl className="mb-6 grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-md:gap-3">
            {(
              [
                [kindIcon(job.kind), "Collection type", kindLabel(job.kind)],
                [
                  "files",
                  "Pages collected",
                  <>
                    {job.pageCount}
                    {job.pageTotal > 0 && <span className="font-normal text-slate-500"> / {job.pageTotal}</span>}
                  </>,
                ],
                ["database", "Markdown size", job.sizeBytes === null ? "—" : fileSize(job.sizeBytes)],
                ["clock", "Created", <LocalDate key="created" value={job.createdAt} />],
              ] as const
            ).map(([icon, label, value]) => (
              <div key={label} className={`${card} px-5 py-4 max-md:px-4 max-md:py-3.5`}>
                <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Icon name={icon} size={14} /> {label}
                </dt>
                <dd className="mt-1.5 text-[15px] font-semibold text-slate-900 max-md:text-sm">{value}</dd>
              </div>
            ))}
          </dl>

          {active(job) && (
            <div className={`${alert("info", "center")} mb-6`}>
              <span className={pageLoader} />
              <div>
                <strong className="font-semibold">
                  {job.status === "queued" ? "Your scrape is waiting in the queue." : "Extracting content…"}
                </strong>
                <p className="mt-0.5 text-xs text-brand-700/80">
                  This page updates on its own. The Markdown is saved to your library
                  {answersEnabled && " and ready for questions"} when it’s ready.
                </p>
              </div>
            </div>
          )}

          {job.status === "failed" && (
            <div className="mb-6 flex items-center justify-between gap-6 rounded-2xl bg-rose-50/70 p-6 ring-1 ring-rose-200/70 max-md:flex-col max-md:items-start max-md:p-5">
              <div className="flex gap-4">
                <span className={iconTile("md", "danger")}>
                  <Icon name="alert" size={18} />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-rose-900">This scrape didn’t finish</h2>
                  <p className="mt-1 text-[13px] wrap-anywhere text-rose-700">
                    {job.error || "The scrape could not be completed."}
                  </p>
                  <p className="mt-2 text-xs text-rose-600/80">
                    Retrying starts a new scrape and keeps this one in your history.
                  </p>
                </div>
              </div>
              <button type="button" className={btn("primary")} onClick={retry} disabled={busy}>
                <Icon name="retry" size={16} />
                {busy ? "Retrying…" : "Retry scrape"}
              </button>
            </div>
          )}

          {job.warning && (
            <Alert variant="warning" className="mb-6">
              {job.warning}
            </Alert>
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
                <div className="flex flex-wrap gap-2">
                  <fieldset className={segmented}>
                    <legend className="sr-only">Show the Markdown</legend>
                    {(["preview", "raw"] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={view === option}
                        className={segment(view === option)}
                        onClick={() => setView(option)}
                      >
                        {option === "preview" ? "Preview" : "Raw"}
                      </button>
                    ))}
                  </fieldset>
                  {answersEnabled ? (
                    <Link
                      href={`/ask?scrape=${id}`}
                      className={btn("primary", "sm")}
                      title={`Ask questions about this ${chatNoun}`}
                    >
                      <Icon name="sparkles" size={15} />
                      {/* Keeps a word on phones: a lone sparkle icon doesn't say "chat". */}
                      <span className="md:hidden">Chat</span>
                      <span className="max-md:hidden">Chat with this {chatNoun}</span>
                    </Link>
                  ) : (
                    searchEnabled && (
                      <Link href="/ask" className={btn("secondary", "toolbar")} title="Search your scrapes">
                        <Icon name="search" size={15} />
                        <span className={toolbarLabel}>Search</span>
                      </Link>
                    )
                  )}
                  <button type="button" className={btn("secondary", "toolbar")} onClick={copy} title="Copy Markdown">
                    <Icon name={copied ? "check" : "copy"} size={15} />
                    <span className={toolbarLabel}>{copied ? "Copied" : "Copy"}</span>
                  </button>
                  <a
                    className={btn("secondary", "toolbar")}
                    href={`/api/scrape/${id}/content?download=1`}
                    title="Download Markdown"
                  >
                    <Icon name="download" size={15} />
                    <span className={toolbarLabel}>Download</span>
                  </a>
                </div>
              )}
            </div>

            {(contentError || copyError) && (
              <div className="px-6 pt-5 max-sm:px-4">
                {contentError ? (
                  <Alert onRetry={retryContent} retrying={contentLoading}>
                    {contentError}
                  </Alert>
                ) : (
                  <Alert>{copyError}</Alert>
                )}
              </div>
            )}

            {markdown !== null && view === "preview" ? (
              <div className="max-h-[650px] overflow-auto px-6 py-5 max-md:px-4">
                <MarkdownDocument text={markdown} />
              </div>
            ) : markdown !== null ? (
              <pre className="max-h-[650px] overflow-auto bg-slate-50/60 px-6 py-5 font-mono text-[12.5px] leading-[1.8] whitespace-pre-wrap wrap-anywhere text-slate-700 max-md:px-4 max-md:text-xs">
                {markdown}
              </pre>
            ) : (
              <EmptyState>
                {job.status === "completed"
                  ? "Loading content…"
                  : "Extracted Markdown will appear here once scraping completes."}
              </EmptyState>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
            <span>
              Job ID <code className={`${inlineCode} ml-1`}>{job.id}</code>
            </span>
            <span>Attempts: {job.attempts}</span>
            {job.finishedAt && (
              <span>
                Finished <LocalDate value={job.finishedAt} />
              </span>
            )}
            {/* A running scrape can't be deleted until it finishes. */}
            {job.status !== "running" && (
              <button
                type="button"
                className={`${btn("danger", "sm")} ml-auto max-sm:ml-0`}
                onClick={() => setConfirmingDelete(true)}
                disabled={deleting}
              >
                <Icon name="trash" size={14} /> {deleting ? "Deleting…" : "Delete"}
              </button>
            )}
          </div>
          {deleteError && <Alert className="mt-3">{deleteError}</Alert>}
          <ConfirmDialog
            open={confirmingDelete}
            title={`Delete “${jobName}”?`}
            onConfirm={() => void remove()}
            onCancel={() => setConfirmingDelete(false)}
          >
            This removes {job.kind === "upload" ? "its Markdown, the uploaded file" : "its Markdown"} and any chats
            about it. It can't be undone.
          </ConfirmDialog>
        </>
      )}
    </>
  );
}

function statusMessage(status: JobResponse["status"]) {
  switch (status) {
    case "queued":
      return "Your scrape is waiting in the queue.";
    case "running":
      return "Extracting content…";
    case "completed":
      return "Scrape complete. The Markdown is ready.";
    case "failed":
      return "This scrape didn’t finish.";
  }
}

const noSubscription = () => () => {};

/**
 * A date in the browser's own locale and time zone. The server renders the page in its own, so
 * the text waits for hydration rather than mismatch it.
 */
function LocalDate({ value }: { value: string }) {
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return <time dateTime={value}>{hydrated ? date(value) : ""}</time>;
}
