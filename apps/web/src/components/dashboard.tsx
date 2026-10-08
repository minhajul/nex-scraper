"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import {
  button,
  dot,
  eyebrow,
  featureIcon,
  notice,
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

const MODES = {
  scrape: {
    label: "Single page",
    icon: "files",
    hint: "Grabs exactly the page you paste.",
  },
  crawl: {
    label: "Whole website",
    icon: "globe",
    hint: "Follows links on the same site, up to 25 pages.",
  },
} as const;

const STEPS = [
  {
    icon: "link",
    title: "Paste a link",
    text: "Any public page, or the start of a site you want crawled.",
  },
  {
    icon: "files",
    title: "Get clean Markdown",
    text: "Menus, ads and scripts are stripped. The content stays.",
  },
  {
    icon: "database",
    title: "Keep it in your library",
    text: "Read, copy or download every result whenever you need it.",
  },
  {
    icon: "sparkles",
    title: "Ask questions",
    text: "Get answers that cite the pages they came from.",
    needsSearch: true,
  },
] as const;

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

  const steps = STEPS.filter((step) => !("needsSearch" in step) || searchEnabled);

  return (
    <>
      <section className="relative mb-6 overflow-hidden rounded-20 border border-sage-250 bg-white bg-[radial-gradient(ellipse_at_100%_0%,var(--color-sage-150),transparent_55%)] p-10 shadow-card max-md:p-6">
        <span className={eyebrow}>
          <span className={dot} /> WEB PAGES IN, CLEAN MARKDOWN OUT
        </span>
        <h1 className="mt-4 max-w-[680px] text-40 leading-[1.1] tracking-[-0.045em] text-sage-950 max-md:text-29">
          Turn any web page into{" "}
          <span className="text-sage-700">clean, AI-ready Markdown.</span>
        </h1>
        <p className="mt-4 max-w-[580px] text-15 leading-[1.7]">
          Paste a link to save one page or crawl a whole site. We strip the
          clutter and keep the content in your library
          {searchEnabled ? ", ready to read, download or ask questions about." : ", ready to read or download."}
        </p>

        <form onSubmit={submit} className="mt-8">
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <legend className="sr-only">What should we collect?</legend>
            <div className="inline-flex rounded-12 border border-sage-250 bg-sage-100 p-1">
              {(Object.keys(MODES) as (keyof typeof MODES)[]).map((key) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center gap-2 rounded-9 px-4 py-2 text-13 font-semibold text-sage-600 transition-colors has-checked:bg-white has-checked:text-slate-900 has-checked:shadow-sm has-focus-visible:outline-3 has-focus-visible:outline-moss-300"
                >
                  <input
                    type="radio"
                    name="mode"
                    value={key}
                    className="sr-only"
                    checked={mode === key}
                    onChange={() => setMode(key)}
                    disabled={busy}
                  />
                  <Icon name={MODES[key].icon} size={16} />
                  {MODES[key].label}
                </label>
              ))}
            </div>
            <span className="text-13 text-slate-500">{MODES[mode].hint}</span>
          </fieldset>

          <label htmlFor="url" className="sr-only">
            Website or page URL
          </label>
          <div className="mt-4 flex gap-3 max-md:flex-col">
            <div className="relative flex flex-1 items-center">
              <Icon
                name="link"
                size={20}
                className="pointer-events-none absolute left-4.5 text-sage-450"
              />
              <input
                id="url"
                type="url"
                className="h-14 rounded-12 pl-13 text-15 shadow-sm"
                placeholder="https://example.com/docs"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
                disabled={busy}
              />
            </div>
            <button
              className={`${button("dark", "none")} h-14 shrink-0 gap-2 rounded-12 px-6 text-15 max-md:w-full`}
              disabled={busy || !url.trim()}
            >
              {busy ? (
                <>
                  <span className={spinner} /> Starting…
                </>
              ) : (
                <>
                  {mode === "crawl" ? "Crawl website" : "Scrape page"}{" "}
                  <Icon name="arrow" size={18} />
                </>
              )}
            </button>
          </div>

          <div className={`${suggestions} mt-3.5`}>
            <span className={suggestionsLabel}>Try one:</span>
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

          {error && (
            <p className={notice("error")} role="alert">
              <Icon name="retry" size={16} /> {error}
            </p>
          )}
        </form>
      </section>

      <section aria-labelledby="how-it-works" className="mb-8">
        <h2 id="how-it-works" className="sr-only">
          How it works
        </h2>
        <ol
          className={`grid gap-3 max-md:grid-cols-2 max-md:gap-2.5 ${
            steps.length === 4 ? "grid-cols-4 max-lg:grid-cols-2" : "grid-cols-3"
          }`}
        >
          {steps.map((step, index) => (
            <li
              key={step.title}
              className="rounded-14 border border-sage-250 bg-white/60 p-4.5 max-md:p-3.5"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-9 place-items-center rounded-9 bg-sage-150 text-sage-700">
                  <Icon name={step.icon} size={18} />
                </span>
                <span className="font-display text-12 font-bold text-sage-400">
                  0{index + 1}
                </span>
              </div>
              <h3 className="mt-3.5 text-15 tracking-[-0.02em] max-md:mt-2.5 max-md:text-14">{step.title}</h3>
              <p className="mt-1.5 text-13 leading-[1.55] max-md:text-12">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {searchEnabled ? <Search /> : <SearchSetup />}

      <section className={panel}>
        <div className={panelHeading}>
          <div className={panelTitleGroup}>
            <h2 className={panelTitle}>Recent scrapes</h2>
            <span className={subtle}>Your latest pages and crawls</span>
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

function SearchSetup() {
  return (
    <section className={`${panel} flex items-start gap-4 px-6 py-5.5`} id="search">
      <span className={`${featureIcon} shrink-0`}>
        <Icon name="sparkles" size={20} />
      </span>
      <div>
        <h2 className="mb-1.5 text-16">Ask questions about your scrapes</h2>
        <p className="max-w-[640px] text-13 leading-[1.6] text-slate-500">
          AI search isn’t set up yet. Add your AI search credentials to the{" "}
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
