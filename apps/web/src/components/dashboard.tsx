"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { Icon } from "./icon";
import { Search } from "./search";
import { JobList } from "./job-list";

export function Dashboard() {
  const router = useRouter();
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
    setBusy(true);
    setError("");
    try {
      const job = await api<Job>("scrape", {
        method: "POST",
        body: JSON.stringify({ url: url.trim(), mode }),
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
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Let’s collect something useful.</h1>
          <p>Give us a URL. We’ll take care of the content.</p>
        </div>
        <span className="heading-icon">
          <Icon name="link" size={26} />
        </span>
      </div>
      <section className="panel scrape-panel">
        <div className="panel-heading">
          <h2>New scrape</h2>
          <span className="subtle">A URL is all you need</span>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="url">Website URL</label>
          <div className="url-input">
            <Icon name="link" />
            <input
              id="url"
              type="url"
              placeholder="https://example.com"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              disabled={busy}
            />
          </div>
          <fieldset className="mode-options">
            <legend>What would you like to collect?</legend>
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
                <small>Just the URL you provide</small>
              </span>
              <Icon name="files" />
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
                <small>Up to 25 pages on the same website</small>
              </span>
              <Icon name="globe" />
            </label>
          </fieldset>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <div className="form-footer">
            <span>
              <Icon name="check" size={16} /> Saved as clean Markdown
            </span>
            <button className="button dark" disabled={busy}>
              {busy ? "Submitting…" : "Start scraping"}{" "}
              <Icon name="arrow" size={18} />
            </button>
          </div>
        </form>
      </section>
      <Search />
      <section className="panel">
        <div className="panel-heading">
          <h2>Recent scrapes</h2>
          <Link className="text-link" href="/scrapes">
            View all <Icon name="arrow" size={16} />
          </Link>
        </div>
        <JobList jobs={jobs} loading={loading} />
      </section>
    </>
  );
}
