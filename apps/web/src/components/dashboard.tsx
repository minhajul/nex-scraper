"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Job, active } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import { Alert, Glow } from "./feedback";
import {
  btn,
  card,
  cardDescription,
  cardHeader,
  cardTitle,
  chip,
  chipRow,
  chipRowLabel,
  iconTile,
  link,
  loader,
  pill,
  segment,
  segmented,
} from "./ui";
import { Icon } from "./icon";
import { JobList } from "./job-list";
import { UploadForm } from "./upload-form";

const MODES = {
  scrape: {
    label: "Single page",
    short: "Page",
    icon: "files",
    hint: "Grabs exactly the page you paste.",
  },
  crawl: {
    label: "Whole website",
    short: "Website",
    icon: "globe",
    hint: "Follows links on the same site, up to 25 pages.",
  },
  upload: {
    label: "Upload files",
    short: "Files",
    icon: "upload",
    hint: "Converts your documents to Markdown, up to 10 at a time.",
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
  const answersEnabled = capabilities.search.model !== null;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<keyof typeof MODES>("scrape");
  const uploadsEnabled = capabilities.uploads?.enabled ?? false;
  const modes = (Object.keys(MODES) as (keyof typeof MODES)[]).filter((key) => key !== "upload" || uploadsEnabled);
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
    if (!targetUrl || busy || mode === "upload") return;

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

  const steps = STEPS.filter((step) => !("needsSearch" in step) || answersEnabled);

  return (
    <>
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-brand-100 bg-linear-to-br from-brand-50 via-white to-sky-50/70 p-10 shadow-soft max-md:p-5">
        <Glow color="brand-200" className="-top-40 -right-32 size-[28rem] opacity-60" />
        <Glow color="sky-100" className="-bottom-48 left-1/4 size-[28rem] opacity-70" />
        <div className="relative">
          <span className={pill}>
            <Icon name="sparkles" size={13} /> {mode === "upload" ? "Documents in" : "Web pages in"}, clean Markdown out
          </span>
          <h1 className="mt-4 max-w-[640px] text-4xl leading-[1.15] font-bold tracking-tight max-md:text-[28px]">
            {mode === "upload" ? "Turn your documents into" : "Turn any web page into"}{" "}
            <span className="bg-linear-to-r from-brand-600 to-sky-500 bg-clip-text text-transparent">
              clean, AI-ready Markdown.
            </span>
          </h1>
          <p className="mt-3 max-w-[560px] text-[15px] leading-relaxed text-slate-500">
            Paste a link to save one page or crawl a whole site{uploadsEnabled ? ", or upload your own documents" : ""}. We strip the
            clutter and keep the content in your library
            {answersEnabled ? ", ready to read, download or ask questions about." : ", ready to read, download or search."}
          </p>

          <div className="mt-8 max-w-[760px]">
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <legend className="sr-only">What should we collect?</legend>
              <div className={`${segmented} max-sm:flex max-sm:w-full`}>
                {modes.map((key) => (
                  <label
                    key={key}
                    className={`${segment(mode === key)} cursor-pointer whitespace-nowrap has-focus-visible:outline-2 has-focus-visible:outline-brand-400 max-sm:flex-1 max-sm:px-2`}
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
                    {/* Short labels on phones keep the three options on one line. */}
                    <span className="sm:hidden">{MODES[key].short}</span>
                    <span className="max-sm:hidden">{MODES[key].label}</span>
                  </label>
                ))}
              </div>
              <span className="text-[13px] text-slate-500">{MODES[mode].hint}</span>
            </fieldset>

            {mode === "upload" ? (
              <UploadForm />
            ) : (
            <form onSubmit={submit}>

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

            <div className={`${chipRow} mt-4`}>
              <span className={chipRowLabel}>Try one:</span>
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
              <Alert className="mt-4">{error}</Alert>
            )}
            </form>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="mb-8">
        <h2 id="how-it-works" className="sr-only">
          How it works
        </h2>
        <ol
          className={`grid gap-4 max-md:grid-cols-2 max-md:gap-3 ${
            steps.length === 4 ? "grid-cols-4 max-xl:grid-cols-2" : "grid-cols-3"
          }`}
        >
          {steps.map((step, index) => (
            <li
              key={step.title}
              className={`${card} p-5 transition-shadow hover:shadow-lifted max-md:p-4`}
            >
              <div className="flex items-center justify-between">
                <span className={iconTile()}>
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
