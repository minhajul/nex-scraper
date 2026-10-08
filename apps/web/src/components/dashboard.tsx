"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active, modelLabel } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import {
  button,
  eyebrow,
  featureIcon,
  notice,
  pageHeading,
  pageTitle,
  panel,
  panelHeading,
  panelTitle,
  panelTitleGroup,
  spinner,
  subtle,
  suggestionChip,
  suggestions,
  suggestionsLabel,
  textLink,
} from "./ui";
import { Icon } from "./icon";
import { Search } from "./search";
import { JobList } from "./job-list";

const SAMPLE_URLS = [
  { label: "Anthropic Docs", url: "https://docs.anthropic.com/en/docs/welcome" },
  { label: "Cloudflare Docs", url: "https://developers.cloudflare.com/workers/" },
  { label: "Hacker News", url: "https://news.ycombinator.com" },
];

export function Dashboard() {
  const router = useRouter();
  const capabilities = useCapabilities();
  const searchEnabled = capabilities.search.enabled;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"scrape" | "crawl">("scrape");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await api<Job[]>("scrape?limit=5");
        if (!cancelled) {
          setJobs(result);
          if (result.some(active)) timer = setTimeout(load, 2500);
        }
      } catch (error) {
        if (!cancelled) setError((error as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const targetUrl = url.trim();
    if (!targetUrl || busy) return;

    setBusy(true);
    setError("");
    try {
      const job = await api<Job>("scrape", {
        method: "POST",
        body: JSON.stringify({ url: targetUrl, mode }),
      });
      setUrl("");
      router.push(`/scrapes/${job.id}`);
    } catch (error) {
      setError((error as Error).message);
      setBusy(false);
    }
  }

  const modeCard = (chosen: boolean) =>
    `flex cursor-pointer items-center gap-3 rounded-9 border px-3.5 py-4.25 max-md:p-3.75 ${
      chosen ? "border-moss-400 bg-sage-100" : "border-sage-250 bg-white"
    }`;
  return (
    <>
      <div className={pageHeading}>
        <div>
          <span className={eyebrow}>WORKSPACE DASHBOARD</span>
          <h1 className={pageTitle}>Web Intelligence & Extraction</h1>
          <p className="text-13">
            Turn pages into clean Markdown, saved to Cloudflare R2
            {searchEnabled && " and ready to ask questions about"}.
          </p>
        </div>
        <span className="grid size-12.25 place-items-center rounded-14 bg-sage-200 text-moss-500 max-md:hidden">
          <Icon name="sparkles" size={24} />
        </span>
      </div>

      <div
        className="mb-6 flex flex-wrap items-center gap-2.5 rounded-10 border border-slate-200 bg-white px-4 py-2.5 shadow-sm"
        title="How your scrapes are processed"
      >
        <span className={pipelinePill}>
          <Icon name="globe" size={14} /> Firecrawl
        </span>
        <span className={pipelineArrow}>→</span>
        <span className={pipelinePill}>
          <Icon name="database" size={14} /> Cloudflare R2
        </span>
        {searchEnabled && (
          <>
            <span className={pipelineArrow}>→</span>
            <span className={pipelinePill}>
              <Icon name="search" size={14} /> Cloudflare AI Search
            </span>
            <span className={pipelineArrow}>→</span>
            <span className={pipelinePill}>
              <Icon name="cpu" size={14} /> {modelLabel(capabilities)}
            </span>
          </>
        )}
      </div>

      <section className={panel}>
        <div className={panelHeading}>
          <div className={panelTitleGroup}>
            <h2 className={panelTitle}>New Ingestion Job</h2>
            <span className={subtle}>
              {searchEnabled
                ? "Extract Markdown and index it for questions"
                : "Extract a page or website as clean Markdown"}
            </span>
          </div>
        </div>

        <form onSubmit={submit} className="px-6.25 py-6 max-md:px-5 max-md:py-5.5">
          <label htmlFor="url">Target Website or Page URL</label>
          <div className="relative mt-2.25 flex items-center">
            <Icon name="link" size={18} className="absolute left-3.75 text-sage-450" />
            <input
              id="url"
              type="url"
              className="pl-11.25"
              placeholder="https://example.com/docs"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              disabled={busy}
            />
          </div>

          <div className={`${suggestions} mt-2.5 mb-4.5`}>
            <span className={suggestionsLabel}>Try sample:</span>
            {SAMPLE_URLS.map((sample, idx) => (
              <button
                key={idx}
                type="button"
                className={suggestionChip}
                disabled={busy}
                onClick={() => setUrl(sample.url)}
              >
                {sample.label}
              </button>
            ))}
          </div>

          <fieldset className="mt-6 mb-5.75 grid grid-cols-2 gap-3.75 max-md:grid-cols-1 max-md:gap-2.5">
            <legend className="mb-2.5 text-12 font-semibold">Extraction Scope</legend>
            <label className={modeCard(mode === "scrape")}>
              <input
                type="radio"
                name="mode"
                value="scrape"
                checked={mode === "scrape"}
                onChange={() => setMode("scrape")}
                disabled={busy}
              />
              <span className="flex-1">
                <strong className="block text-12">Single page</strong>
                <small className={modeHint}>Ingest exact target URL (fastest)</small>
              </span>
              <Icon name="files" size={20} className="text-moss-400" />
            </label>
            <label className={modeCard(mode === "crawl")}>
              <input
                type="radio"
                name="mode"
                value="crawl"
                checked={mode === "crawl"}
                onChange={() => setMode("crawl")}
                disabled={busy}
              />
              <span className="flex-1">
                <strong className="block text-12">Website crawl</strong>
                <small className={modeHint}>Traverse up to 25 linked sub-pages</small>
              </span>
              <Icon name="globe" size={20} className="text-moss-400" />
            </label>
          </fieldset>

          {error && (
            <p className={notice("error")} role="alert">
              <Icon name="retry" size={16} /> {error}
            </p>
          )}

          <div className="flex items-center justify-between pt-2 max-md:gap-3">
            <span className="flex items-center gap-1.5 text-11 text-sage-500 max-md:text-9">
              <Icon name="check" size={16} /> Saved to Cloudflare R2
            </span>
            <button
              className={`${button("dark", "none")} gap-2 rounded-9 px-4.5 py-2.75 text-[13.5px] max-md:px-4 max-md:text-12`}
              disabled={busy || !url.trim()}
            >
              {busy ? (
                <>
                  <span className={spinner} /> Ingesting…
                </>
              ) : (
                <>
                  Start extraction <Icon name="arrow" size={16} />
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {searchEnabled ? <Search /> : <SearchSetup />}

      <section className={panel}>
        <div className={panelHeading}>
          <div className={panelTitleGroup}>
            <h2 className={panelTitle}>Recent Scrapes</h2>
            <span className={subtle}>Latest extraction jobs and indexing statuses</span>
          </div>
          <Link className={textLink} href="/scrapes">
            View all <Icon name="arrow" size={16} />
          </Link>
        </div>
        <JobList jobs={jobs} loading={loading} />
      </section>
    </>
  );
}

const pipelinePill =
  "inline-flex items-center gap-1.5 text-12 font-semibold text-slate-700";
const pipelineArrow = "text-12 text-slate-400";
const modeHint = "mt-0.75 block text-10 font-normal text-sage-500";

function SearchSetup() {
  return (
    <section className={`${panel} flex items-start gap-4 px-6 py-5.5`} id="search">
      <span className={`${featureIcon} shrink-0`}>
        <Icon name="sparkles" size={20} />
      </span>
      <div>
        <h2 className="mb-1.5 text-16">Ask questions about your scrapes</h2>
        <p className="max-w-[640px] text-13 leading-[1.6] text-slate-500">
          AI search isn’t set up yet. Add your Cloudflare AI Search details to
          the{" "}
          <code className="rounded-4 bg-slate-100 px-1.25 py-px text-12">
            ai-search-credentials
          </code>{" "}
          secret and redeploy to get answers with sources from everything
          you’ve scraped.
        </p>
      </div>
    </section>
  );
}
