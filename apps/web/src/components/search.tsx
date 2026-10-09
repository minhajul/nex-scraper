"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";
import {
  alert,
  btn,
  card,
  cardDescription,
  cardHeader,
  cardTitle,
  chip,
  field,
  link,
  loader,
  segment,
  segmented,
} from "./ui";
import { Icon } from "./icon";

type TabMode = "ask" | "search";

type SearchResultItem = {
  id: string;
  score: number;
  text: string;
  jobId: string;
  title: string;
  url: string;
};

type SearchResponse = {
  query: string;
  results: SearchResultItem[];
};

type AskCitation = {
  id: string;
  jobId: string;
  title: string;
  url: string;
  text: string;
};

type AskResponse = {
  question: string;
  answer: string;
  citations: AskCitation[];
};

const SUGGESTIONS = [
  "What is this website or product about?",
  "List the key features and capabilities",
  "What are the pricing tiers or options?",
];

export function Search() {
  const [tab, setTab] = useState<TabMode>("ask");
  const [query, setQuery] = useState("");
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [askResponse, setAskResponse] = useState<AskResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function handleQuery(textToRun?: string) {
    const q = (textToRun ?? query).trim();
    if (!q || busy) return;
    if (textToRun) setQuery(textToRun);

    setBusy(true);
    setError("");

    try {
      if (tab === "ask") {
        setAskResponse(null);
        const res = await api<AskResponse>("ask", {
          method: "POST",
          body: JSON.stringify({ question: q }),
        });
        setAskResponse(res);
      } else {
        setSearchResponse(null);
        const res = await api<SearchResponse>("search", {
          method: "POST",
          body: JSON.stringify({ query: q }),
        });
        setSearchResponse(res);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleQuery();
  }

  async function copyAnswer() {
    if (!askResponse?.answer) return;
    await navigator.clipboard.writeText(askResponse.answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section className={`${card} mb-8 scroll-mt-24`} id="search">
      <div className={cardHeader}>
        <div>
          <h2 className={cardTitle}>Ask your library</h2>
          <p className={cardDescription}>
            Get answers with sources from everything you’ve scraped
          </p>
        </div>

        <div className={`${segmented} max-sm:w-full`} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ask"}
            className={`${segment(tab === "ask")} max-sm:flex-1`}
            onClick={() => {
              setTab("ask");
              setError("");
            }}
          >
            <Icon name="sparkles" size={15} /> Ask AI
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "search"}
            className={`${segment(tab === "search")} max-sm:flex-1`}
            onClick={() => {
              setTab("search");
              setError("");
            }}
          >
            <Icon name="search" size={15} /> Passages
          </button>
        </div>
      </div>

      <form onSubmit={submit} className="px-6 pt-5 pb-5 max-sm:px-4">
        <div className="flex items-stretch gap-2 max-sm:flex-col">
          <div className="relative flex flex-1 items-center">
            <Icon
              name={tab === "ask" ? "sparkles" : "search"}
              size={17}
              className="pointer-events-none absolute left-3.5 text-brand-400"
            />
            <input
              id="search-query"
              type="search"
              className={`${field} h-11 pl-10`}
              placeholder={
                tab === "ask"
                  ? "Ask any question grounded in your scraped content…"
                  : "Search indexed passages by keywords or meaning…"
              }
              maxLength={1000}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              required
              disabled={busy}
            />
          </div>
          <button
            className={`${btn("primary")} h-11 max-sm:w-full`}
            disabled={busy || !query.trim()}
          >
            {busy ? (
              <>
                <span className={loader} /> {tab === "ask" ? "Thinking…" : "Searching…"}
              </>
            ) : (
              <>
                {tab === "ask" ? "Ask" : "Search"} <Icon name="arrow" size={16} />
              </>
            )}
          </button>
        </div>

        {tab === "ask" && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs text-slate-500">Try asking:</span>
            {SUGGESTIONS.map((item, idx) => (
              <button
                key={idx}
                type="button"
                className={chip}
                disabled={busy}
                onClick={() => void handleQuery(item)}
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </form>

      <div aria-live="polite" aria-busy={busy} className="px-6 pb-6 empty:p-0 max-sm:px-4">
        {error && (
          <div className={alert("error")} role="alert">
            <Icon name="alert" size={16} className="mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {tab === "ask" && askResponse && (
          <div className="animate-fade-up">
            <div className="rounded-2xl bg-linear-to-br from-brand-50 to-sky-50/60 p-px">
              <div className="rounded-[15px] bg-white/85 px-6 py-5 max-sm:px-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="inline-flex items-center gap-2 text-[13px] font-semibold text-brand-700">
                    <span className="grid size-6 place-items-center rounded-md bg-brand-100 text-brand-600">
                      <Icon name="sparkles" size={13} />
                    </span>
                    Answer
                  </div>
                  <button
                    type="button"
                    className={btn("ghost", "sm")}
                    onClick={copyAnswer}
                    title="Copy answer to clipboard"
                  >
                    <Icon name={copied ? "check" : "copy"} size={14} />
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>

                <div className="flex flex-col gap-3">
                  {askResponse.answer.split("\n\n").map((para, i) => (
                    <p key={i} className="text-[14.5px] leading-7 text-slate-700">
                      {para}
                    </p>
                  ))}
                </div>
              </div>
            </div>

            {askResponse.citations.length > 0 && (
              <div className="mt-6">
                <h3 className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
                  <Icon name="files" size={15} className="text-slate-400" />
                  Sources
                  <span className="rounded-full bg-slate-100 px-2 text-xs font-medium text-slate-500">
                    {askResponse.citations.length}
                  </span>
                </h3>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
                  {askResponse.citations.map((c, i) => (
                    <article
                      className="group flex flex-col gap-1.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 transition-all hover:border-brand-200 hover:shadow-soft"
                      key={`${c.id}-${i}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="grid size-5 shrink-0 place-items-center rounded-md bg-brand-50 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100">
                          {i + 1}
                        </span>
                        <h4
                          className="flex-1 truncate text-[13px] font-semibold"
                          title={c.title}
                        >
                          {c.title}
                        </h4>
                        <Link
                          href={`/scrapes/${c.jobId}`}
                          className="text-slate-400 transition-colors hover:text-brand-600"
                          title="View scrape"
                          aria-label={`View scrape ${c.title}`}
                        >
                          <Icon name="external" size={14} />
                        </Link>
                      </div>
                      <a
                        className="truncate text-xs text-slate-400 hover:text-brand-600"
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {c.url}
                      </a>
                      <p className="line-clamp-3 text-[13px] leading-relaxed text-slate-600">
                        {c.text}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "search" && searchResponse && (
          <div className="animate-fade-up">
            <p className="mb-3 text-[13px] text-slate-500">
              {searchResponse.results.length
                ? `Found ${searchResponse.results.length} relevant passages`
                : "No matching passages yet. New scrapes can take a few minutes to be indexed, or try a different query."}
            </p>

            <div className="flex flex-col gap-3">
              {searchResponse.results.map((result, index) => (
                <article
                  className="rounded-xl border border-slate-200/80 bg-white px-5 py-4 transition-all hover:border-brand-200 hover:shadow-soft max-sm:px-4"
                  key={`${result.id}-${index}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-emerald-700 ring-1 ring-emerald-600/15"
                        title={`Relevance score: ${(result.score * 100).toFixed(1)}%`}
                      >
                        {Math.round(result.score * 100)}% match
                      </span>
                      <h3 className="truncate text-sm font-semibold">
                        <Link className="hover:text-brand-700" href={`/scrapes/${result.jobId}`}>
                          {result.title}
                        </Link>
                      </h3>
                    </div>
                    <Link className={`${link} text-[13px] max-sm:hidden`} href={`/scrapes/${result.jobId}`}>
                      View scrape <Icon name="arrow" size={14} />
                    </Link>
                  </div>
                  <a
                    className="mt-1 block text-xs wrap-anywhere text-slate-400 hover:text-brand-600"
                    href={result.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {result.url}
                  </a>
                  <p className="mt-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-slate-600">
                    {result.text}
                  </p>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
