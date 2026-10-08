"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active, modelLabel, storageLabel } from "@/lib/client";
import { useCapabilities } from "./capabilities";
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
  const storage = storageLabel(capabilities);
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

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">WORKSPACE DASHBOARD</span>
          <h1>Web Intelligence & Extraction</h1>
          <p>
            Turn pages into clean Markdown, saved to {storage}
            {searchEnabled && " and ready to ask questions about"}.
          </p>
        </div>
        <span className="heading-icon">
          <Icon name="sparkles" size={24} />
        </span>
      </div>

      <div className="pipeline-strip" title="How your scrapes are processed">
        <span className="pipeline-pill">
          <Icon name="globe" size={14} /> Firecrawl
        </span>
        <span className="pipeline-arrow">→</span>
        <span className="pipeline-pill">
          <Icon name="database" size={14} /> {storage}
        </span>
        {searchEnabled && (
          <>
            <span className="pipeline-arrow">→</span>
            <span className="pipeline-pill">
              <Icon name="search" size={14} /> Cloudflare AI Search
            </span>
            <span className="pipeline-arrow">→</span>
            <span className="pipeline-pill">
              <Icon name="cpu" size={14} /> {modelLabel(capabilities)}
            </span>
          </>
        )}
      </div>

      <section className="panel scrape-panel">
        <div className="panel-heading">
          <div className="panel-title-group">
            <h2>New Ingestion Job</h2>
            <span className="subtle">
              {searchEnabled
                ? "Extract Markdown and index it for questions"
                : "Extract a page or website as clean Markdown"}
            </span>
          </div>
        </div>

        <form onSubmit={submit}>
          <label htmlFor="url">Target Website or Page URL</label>
          <div className="url-input">
            <Icon name="link" size={18} />
            <input
              id="url"
              type="url"
              placeholder="https://example.com/docs"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              disabled={busy}
            />
          </div>

          <div className="search-suggestions" style={{ marginTop: 10, marginBottom: 18 }}>
            <span className="suggestions-label">Try sample:</span>
            {SAMPLE_URLS.map((sample, idx) => (
              <button
                key={idx}
                type="button"
                className="suggestion-chip"
                disabled={busy}
                onClick={() => setUrl(sample.url)}
              >
                {sample.label}
              </button>
            ))}
          </div>

          <fieldset className="mode-options">
            <legend>Extraction Scope</legend>
            <label className={`mode-card ${mode === "scrape" ? "chosen" : ""}`}>
              <input
                type="radio"
                name="mode"
                value="scrape"
                checked={mode === "scrape"}
                onChange={() => setMode("scrape")}
                disabled={busy}
              />
              <span>
                <strong>Single page</strong>
                <small>Ingest exact target URL (fastest)</small>
              </span>
              <Icon name="files" size={20} />
            </label>
            <label className={`mode-card ${mode === "crawl" ? "chosen" : ""}`}>
              <input
                type="radio"
                name="mode"
                value="crawl"
                checked={mode === "crawl"}
                onChange={() => setMode("crawl")}
                disabled={busy}
              />
              <span>
                <strong>Website crawl</strong>
                <small>Traverse up to 25 linked sub-pages</small>
              </span>
              <Icon name="globe" size={20} />
            </label>
          </fieldset>

          {error && (
            <p className="notice error" role="alert">
              <Icon name="retry" size={16} /> {error}
            </p>
          )}

          <div className="form-footer">
            <span>
              <Icon name="check" size={16} /> Saved to {storage}
            </span>
            <button className="button dark" disabled={busy || !url.trim()}>
              {busy ? (
                <>
                  <span className="spinner" /> Ingesting…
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

      <section className="panel">
        <div className="panel-heading">
          <div className="panel-title-group">
            <h2>Recent Scrapes</h2>
            <span className="subtle">Latest extraction jobs and indexing statuses</span>
          </div>
          <Link className="text-link" href="/scrapes">
            View all <Icon name="arrow" size={16} />
          </Link>
        </div>
        <JobList jobs={jobs} loading={loading} />
      </section>
    </>
  );
}

function SearchSetup() {
  return (
    <section className="panel search-setup" id="search">
      <span className="feature-icon">
        <Icon name="sparkles" size={20} />
      </span>
      <div>
        <h2>Ask questions about your scrapes</h2>
        <p>
          AI search isn’t set up yet. Add your Cloudflare AI Search details to
          the <code>ai-search-credentials</code> secret and redeploy to get
          answers with sources from everything you’ve scraped.
        </p>
      </div>
    </section>
  );
}
