"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import {
  alert,
  btn,
  card,
  cardDescription,
  cardHeader,
  cardTitle,
  chip,
  iconTile,
  link,
  loader,
  pill,
  segment,
  segmented,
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
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-brand-100 bg-linear-to-br from-brand-50 via-white to-sky-50/70 p-10 shadow-soft max-md:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-brand-200/40 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-sky-100/60 blur-3xl"
        />
        <div className="relative">
          <span className={pill}>
            <Icon name="sparkles" size={13} /> Web pages in, clean Markdown out
          </span>
          <h1 className="mt-4 max-w-[640px] text-4xl leading-[1.15] font-bold tracking-tight max-md:text-[28px]">
            Turn any web page into{" "}
            <span className="bg-linear-to-r from-brand-600 to-sky-500 bg-clip-text text-transparent">
              clean, AI-ready Markdown.
            </span>
          </h1>
          <p className="mt-3 max-w-[560px] text-[15px] leading-relaxed text-slate-500">
            Paste a link to save one page or crawl a whole site. We strip the
            clutter and keep the content in your library
            {searchEnabled ? ", ready to read, download or ask questions about." : ", ready to read or download."}
          </p>

          <form onSubmit={submit} className="mt-8 max-w-[760px]">
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <legend className="sr-only">What should we collect?</legend>
              <div className={segmented}>
                {(Object.keys(MODES) as (keyof typeof MODES)[]).map((key) => (
                  <label
                    key={key}
                    className={`${segment(mode === key)} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-brand-400`}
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
                    <Icon name={MODES[key].icon} size={15} />
                    {MODES[key].label}
                  </label>
                ))}
              </div>
              <span className="text-[13px] text-slate-500">{MODES[mode].hint}</span>
            </fieldset>

            <label htmlFor="url" className="sr-only">
              Website or page URL
            </label>
            <div className="mt-3 flex gap-2 rounded-2xl bg-white p-2 shadow-lifted ring-1 ring-slate-200/80 transition-shadow focus-within:ring-2 focus-within:ring-brand-300 max-sm:flex-col">
              <div className="relative flex flex-1 items-center">
                <Icon
                  name="link"
                  size={18}
                  className="pointer-events-none absolute left-3.5 text-slate-400"
                />
                <input
                  id="url"
                  type="url"
                  className="h-12 w-full rounded-xl bg-transparent pr-3 pl-11 text-[15px] text-slate-900 outline-none placeholder:text-slate-400"
                  placeholder="https://example.com/docs"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                  disabled={busy}
                />
              </div>
              <button
                className={`${btn("primary", "lg")} max-sm:w-full`}
                disabled={busy || !url.trim()}
              >
                {busy ? (
                  <>
                    <span className={loader} /> Starting…
                  </>
                ) : (
                  <>
                    {mode === "crawl" ? "Crawl website" : "Scrape page"}
                    <Icon name="arrow" size={17} />
                  </>
                )}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs text-slate-500">Try one:</span>
              {SAMPLE_URLS.map((sample, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={chip}
                  disabled={busy}
                  onClick={() => setUrl(sample.url)}
                >
                  {sample.label}
                </button>
              ))}
            </div>

            {error && (
              <p className={`${alert("error")} mt-4`} role="alert">
                <Icon name="alert" size={16} className="mt-0.5" /> {error}
              </p>
            )}
          </form>
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="mb-8">
        <h2 id="how-it-works" className="sr-only">
          How it works
        </h2>
        <ol
          className={`grid gap-4 max-md:grid-cols-2 max-md:gap-3 ${
            steps.length === 4 ? "grid-cols-4 max-lg:grid-cols-2" : "grid-cols-3"
          }`}
        >
          {steps.map((step, index) => (
            <li
              key={step.title}
              className={`${card} p-5 transition-shadow hover:shadow-lifted max-md:p-4`}
            >
              <div className="flex items-center justify-between">
                <span className={iconTile}>
                  <Icon name={step.icon} size={18} />
                </span>
                <span className="font-display text-xs font-semibold text-slate-300">
                  0{index + 1}
                </span>
              </div>
              <h3 className="mt-4 text-[15px] font-semibold max-md:text-sm">{step.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {searchEnabled ? <Search /> : <SearchSetup />}

      <section className={`${card} overflow-hidden`}>
        <div className={cardHeader}>
          <div>
            <h2 className={cardTitle}>Recent scrapes</h2>
            <p className={cardDescription}>Your latest pages and crawls</p>
          </div>
          <Link className={link} href="/scrapes">
            View all <Icon name="arrow" size={15} />
          </Link>
        </div>
        <JobList jobs={jobs} loading={loading} />
      </section>
    </>
  );
}

function SearchSetup() {
  return (
    <section className={`${card} mb-8 flex items-start gap-4 p-6 max-md:p-4`} id="search">
      <span className={iconTile}>
        <Icon name="sparkles" size={18} />
      </span>
      <div>
        <h2 className={cardTitle}>Ask questions about your scrapes</h2>
        <p className="mt-1 max-w-[640px] text-[13px] leading-relaxed text-slate-500">
          AI search isn’t set up yet. Add your AI search credentials to the{" "}
          <code className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
            ai-search-credentials
          </code>{" "}
          secret and redeploy to get answers with sources from everything
          you’ve scraped.
        </p>
      </div>
    </section>
  );
}
