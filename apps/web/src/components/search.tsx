"use client";
import Link from "next/link";
import { useState } from "react";
import { api, modelLabel } from "@/lib/client";
import { useCapabilities } from "./capabilities";
import {
  button,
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
  const model = modelLabel(useCapabilities());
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

  const tabClass = (active: boolean) =>
    `inline-flex cursor-pointer items-center gap-1.75 rounded-7 px-3.5 py-1.75 text-13 font-semibold transition-all duration-150 hover:text-slate-900 max-sm:flex-1 max-sm:justify-center ${
      active
        ? "bg-white text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
        : "bg-transparent text-slate-500"
    }`;
  return (
    <section className={panel} id="search">
      <div className={panelHeading}>
        <div className={panelTitleGroup}>
          <h2 className={panelTitle}>Intelligence & Search</h2>
          <span className={subtle}>
            Answers with sources from your scrapes
            {model && ` · ${model}`}
          </span>
        </div>

        <div
          className="inline-flex items-center gap-0.75 rounded-9 border border-slate-200 bg-slate-100 p-0.75 max-sm:w-full max-sm:justify-stretch"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ask"}
            className={tabClass(tab === "ask")}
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
            className={tabClass(tab === "search")}
            onClick={() => {
              setTab("search");
              setError("");
            }}
          >
            <Icon name="search" size={15} /> Passages
          </button>
        </div>
      </div>

      <form onSubmit={submit} className="px-6.25 pt-6 pb-5">
        <div className="flex items-stretch gap-3 max-sm:flex-col">
          <div className="relative flex flex-1 items-center">
            <Icon
              name={tab === "ask" ? "sparkles" : "search"}
              size={18}
              className="pointer-events-none absolute left-3.75 text-slate-500"
            />
            <input
              id="search-query"
              type="search"
              className="h-12 rounded-10 pl-11 text-[14.5px]"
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
            className={`${button("dark", "none")} h-12 shrink-0 gap-2 rounded-10 px-5.5 text-14 max-sm:w-full`}
            disabled={busy || !query.trim()}
          >
            {busy ? (
              <>
                <span className={spinner} /> {tab === "ask" ? "Synthesizing…" : "Searching…"}
              </>
            ) : (
              <>
                {tab === "ask" ? "Ask" : "Search"} <Icon name="arrow" size={16} />
              </>
            )}
          </button>
        </div>

        {tab === "ask" && (
          <div className={`${suggestions} mt-3.5`}>
            <span className={suggestionsLabel}>Try asking:</span>
            {SUGGESTIONS.map((item, idx) => (
              <button
                key={idx}
                type="button"
                className={suggestionChip}
                disabled={busy}
                onClick={() => void handleQuery(item)}
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </form>

      <div aria-live="polite" aria-busy={busy} className="px-6.25 pb-6.25 empty:p-0">
        {error && (
          <div className={`${notice("error")} flex items-center gap-2.5`} role="alert">
            <Icon name="retry" size={16} />
            <span>{error}</span>
          </div>
        )}

        {tab === "ask" && askResponse && (
          <div>
            <div className="mb-6 rounded-12 border border-emerald-100 bg-white px-6 py-5.5 shadow-[0_2px_5px_color-mix(in_srgb,var(--color-emerald-600)_5%,transparent)]">
              <div className="mb-4 flex items-center justify-between border-b border-emerald-50 pb-3">
                <div className="inline-flex items-center gap-1.75 text-12 font-bold tracking-[0.05em] text-emerald-600 uppercase">
                  <Icon name="sparkles" size={14} /> Grounded AI Answer
                </div>
                <button
                  type="button"
                  className={`${button("secondary", "none")} gap-1.5 rounded-7 px-3.25 py-1.75 text-[12.5px]`}
                  onClick={copyAnswer}
                  title="Copy answer to clipboard"
                >
                  <Icon name={copied ? "check" : "copy"} size={14} />
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="flex flex-col gap-3">
                {askResponse.answer.split("\n\n").map((para, i) => (
                  <p key={i} className="m-0 text-[14.5px] leading-[1.75] text-slate-800">
                    {para}
                  </p>
                ))}
              </div>
            </div>

            {askResponse.citations.length > 0 && (
              <div className="mt-6">
                <div className="mb-3.5">
                  <h3 className="m-0 flex items-center gap-2 text-14 font-bold text-slate-900">
                    <Icon name="files" size={16} /> Referenced Sources ({askResponse.citations.length})
                  </h3>
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3.5">
                  {askResponse.citations.map((c, i) => (
                    <article
                      className="flex flex-col gap-2 rounded-10 border border-slate-200 bg-white px-4 py-3.75 transition-all duration-150 hover:-translate-y-px hover:border-slate-400 hover:shadow-sm"
                      key={`${c.id}-${i}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 rounded-6 border border-emerald-200 bg-emerald-50 px-1.75 py-0.5 text-11 font-bold text-emerald-600">
                          [{i + 1}]
                        </span>
                        <h4
                          className="m-0 flex-1 overflow-hidden text-13 font-semibold text-ellipsis whitespace-nowrap text-slate-900"
                          title={c.title}
                        >
                          {c.title}
                        </h4>
                        <Link
                          href={`/scrapes/${c.jobId}`}
                          className="flex items-center text-slate-500 transition-colors hover:text-emerald-600"
                          title="View scrape job"
                        >
                          <Icon name="external" size={14} />
                        </Link>
                      </div>
                      <a
                        className="block overflow-hidden text-11 text-ellipsis whitespace-nowrap text-slate-500 hover:text-emerald-600 hover:underline"
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {c.url}
                      </a>
                      <p className="m-0 line-clamp-3 text-12 leading-[1.6] text-slate-600">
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
          <div>
            <div className="mb-4 border-b border-slate-200 pb-3">
              <span className="text-12 text-slate-500">
                {searchResponse.results.length
                  ? `Found ${searchResponse.results.length} relevant passages`
                  : "No matching indexed passages found. Wait for Cloudflare AI Search to sync, or try a different query."}
              </span>
            </div>

            <div className="flex flex-col gap-3.5">
              {searchResponse.results.map((result, index) => (
                <article
                  className="rounded-10 border border-slate-200 bg-white px-5 py-4.5 transition-all duration-150 hover:border-slate-300 hover:shadow-sm"
                  key={`${result.id}-${index}`}
                >
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="shrink-0 rounded-6 border border-emerald-200 bg-emerald-50 px-2 py-0.75 text-11 font-bold whitespace-nowrap text-emerald-600"
                        title={`Relevance score: ${(result.score * 100).toFixed(1)}%`}
                      >
                        {Math.round(result.score * 100)}% match
                      </span>
                      <h3 className="m-0 overflow-hidden text-15 font-semibold text-ellipsis whitespace-nowrap">
                        <Link className="hover:text-emerald-600" href={`/scrapes/${result.jobId}`}>
                          {result.title}
                        </Link>
                      </h3>
                    </div>
                    <Link className={textLink} href={`/scrapes/${result.jobId}`}>
                      View scrape <Icon name="arrow" size={14} />
                    </Link>
                  </div>
                  <a
                    className="mt-1.25 block text-12 wrap-anywhere text-slate-500 hover:text-emerald-600 hover:underline"
                    href={result.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {result.url}
                  </a>
                  <p className="mt-2.5 mb-0 text-[13.5px] leading-[1.7] whitespace-pre-wrap wrap-anywhere text-slate-700">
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
