"use client";
import Link from "next/link";
import { useState } from "react";
import { api, modelLabel } from "@/lib/client";
import { useCapabilities } from "./capabilities";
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

  return (
    <section className="panel search-panel" id="search">
      <div className="panel-heading">
        <div className="panel-title-group">
          <h2>Intelligence & Search</h2>
          <span className="subtle">
            Answers with sources from your scrapes
            {model && ` · ${model}`}
          </span>
        </div>

        <div className="search-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ask"}
            className={`search-tab ${tab === "ask" ? "active" : ""}`}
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
            className={`search-tab ${tab === "search" ? "active" : ""}`}
            onClick={() => {
              setTab("search");
              setError("");
            }}
          >
            <Icon name="search" size={15} /> Passages
          </button>
        </div>
      </div>

      <form onSubmit={submit} className="search-form">
        <div className="search-controls">
          <div className="search-input-wrapper">
            <Icon name={tab === "ask" ? "sparkles" : "search"} size={18} className="search-input-icon" />
            <input
              id="search-query"
              type="search"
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
          <button className="button dark search-submit-btn" disabled={busy || !query.trim()}>
            {busy ? (
              <>
                <span className="spinner" /> {tab === "ask" ? "Synthesizing…" : "Searching…"}
              </>
            ) : (
              <>
                {tab === "ask" ? "Ask" : "Search"} <Icon name="arrow" size={16} />
              </>
            )}
          </button>
        </div>

        {tab === "ask" && (
          <div className="search-suggestions">
            <span className="suggestions-label">Try asking:</span>
            {SUGGESTIONS.map((item, idx) => (
              <button
                key={idx}
                type="button"
                className="suggestion-chip"
                disabled={busy}
                onClick={() => void handleQuery(item)}
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </form>

      <div aria-live="polite" aria-busy={busy} className="search-content-area">
        {error && (
          <div className="notice error search-error" role="alert">
            <Icon name="retry" size={16} />
            <span>{error}</span>
          </div>
        )}

        {tab === "ask" && askResponse && (
          <div className="search-results">
            <div className="ask-answer-card">
              <div className="ask-answer-header">
                <div className="ask-answer-badge">
                  <Icon name="sparkles" size={14} /> Grounded AI Answer
                </div>
                <button
                  type="button"
                  className="button secondary small copy-btn"
                  onClick={copyAnswer}
                  title="Copy answer to clipboard"
                >
                  <Icon name={copied ? "check" : "copy"} size={14} />
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="ask-answer-body">
                {askResponse.answer.split("\n\n").map((para, i) => (
                  <p key={i} className="ask-paragraph">
                    {para}
                  </p>
                ))}
              </div>
            </div>

            {askResponse.citations.length > 0 && (
              <div className="ask-citations">
                <div className="citations-header-row">
                  <h3 className="ask-citations-heading">
                    <Icon name="files" size={16} /> Referenced Sources ({askResponse.citations.length})
                  </h3>
                </div>

                <div className="citations-grid">
                  {askResponse.citations.map((c, i) => (
                    <article className="citation-card" key={`${c.id}-${i}`}>
                      <div className="citation-card-top">
                        <span className="citation-pill">[{i + 1}]</span>
                        <h4 className="citation-title" title={c.title}>
                          {c.title}
                        </h4>
                        <Link href={`/scrapes/${c.jobId}`} className="citation-link" title="View scrape job">
                          <Icon name="external" size={14} />
                        </Link>
                      </div>
                      <a className="citation-url" href={c.url} target="_blank" rel="noopener noreferrer">
                        {c.url}
                      </a>
                      <p className="citation-excerpt">{c.text}</p>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "search" && searchResponse && (
          <div className="search-results">
            <div className="results-status-bar">
              <span className="subtle">
                {searchResponse.results.length
                  ? `Found ${searchResponse.results.length} relevant passages`
                  : "No matching indexed passages found. Wait for Cloudflare AI Search to sync, or try a different query."}
              </span>
            </div>

            <div className="passages-list">
              {searchResponse.results.map((result, index) => (
                <article className="passage-card" key={`${result.id}-${index}`}>
                  <div className="passage-header">
                    <div className="passage-title-group">
                      <span className="passage-score" title={`Relevance score: ${(result.score * 100).toFixed(1)}%`}>
                        {Math.round(result.score * 100)}% match
                      </span>
                      <h3>
                        <Link href={`/scrapes/${result.jobId}`}>{result.title}</Link>
                      </h3>
                    </div>
                    <Link className="text-link" href={`/scrapes/${result.jobId}`}>
                      View scrape <Icon name="arrow" size={14} />
                    </Link>
                  </div>
                  <a className="search-source" href={result.url} target="_blank" rel="noopener noreferrer">
                    {result.url}
                  </a>
                  <p className="search-excerpt">{result.text}</p>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
