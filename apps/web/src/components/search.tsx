"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";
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

export function Search() {
  const [tab, setTab] = useState<TabMode>("ask");
  const [query, setQuery] = useState("");
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [askResponse, setAskResponse] = useState<AskResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");

    try {
      if (tab === "ask") {
        setAskResponse(null);
        const res = await api<AskResponse>("ask", {
          method: "POST",
          body: JSON.stringify({ question: trimmed }),
        });
        setAskResponse(res);
      } else {
        setSearchResponse(null);
        const res = await api<SearchResponse>("search", {
          method: "POST",
          body: JSON.stringify({ query: trimmed }),
        });
        setSearchResponse(res);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel search-panel" id="search">
      <div className="panel-heading">
        <h2>{tab === "ask" ? "Ask your content" : "Search passages"}</h2>
        <span className="subtle">Managed retrieval</span>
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
          <Icon name="files" size={16} /> Ask AI (/ask)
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
          <Icon name="link" size={16} /> Semantic Search (/search)
        </button>
      </div>

      <form onSubmit={submit} className="search-form">
        <label htmlFor="search-query">
          {tab === "ask" ? "What question would you like to ask?" : "What are you looking for?"}
        </label>
        <div className="search-controls">
          <input
            id="search-query"
            type="search"
            placeholder={
              tab === "ask"
                ? "What does this website do? What are the key features or pricing?"
                : "Find pricing, features, or a topic…"
            }
            maxLength={1000}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            required
            disabled={busy}
          />
          <button className="button dark" disabled={busy || !query.trim()}>
            {busy ? (tab === "ask" ? "Thinking…" : "Searching…") : (tab === "ask" ? "Ask" : "Search")}{" "}
            <Icon name="arrow" size={18} />
          </button>
        </div>
        <p className="search-hint">
          {tab === "ask"
            ? "Answers are synthesized by Cloudflare Workers AI using passages indexed in Cloudflare AI Search."
            : "Direct passages retrieved from Cloudflare AI Search indexed over your R2 Markdown documents."}
        </p>
      </form>

      <div aria-live="polite" aria-busy={busy}>
        {error && <p className="notice error" role="alert">{error}</p>}

        {tab === "ask" && askResponse && (
          <div className="search-results">
            <div className="ask-answer-box">
              <div className="ask-answer-badge">
                <Icon name="check" size={14} /> AI Synthesis
              </div>
              <p className="ask-answer-text">{askResponse.answer}</p>
            </div>

            {askResponse.citations.length > 0 && (
              <div className="ask-citations">
                <h3 className="ask-citations-heading">Sources & Citations</h3>
                {askResponse.citations.map((c, i) => (
                  <article className="citation-item" key={`${c.id}-${i}`}>
                    <div className="citation-header">
                      <div className="citation-title-wrap">
                        <span className="citation-num">[{i + 1}]</span>
                        <Link href={`/scrapes/${c.jobId}`} className="text-link">
                          <strong>{c.title}</strong>
                        </Link>
                      </div>
                      <Link className="text-link" href={`/scrapes/${c.jobId}`}>
                        View scrape <Icon name="arrow" size={14} />
                      </Link>
                    </div>
                    <a className="search-source" href={c.url} target="_blank" rel="noopener noreferrer">
                      {c.url}
                    </a>
                    <p className="search-excerpt">{c.text}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "search" && searchResponse && (
          <div className="search-results">
            <p className="subtle">
              {searchResponse.results.length
                ? `${searchResponse.results.length} matching passages`
                : "No matching content yet. Try another phrase, or wait for your recent scrapes to finish indexing."}
            </p>
            {searchResponse.results.map((result, index) => (
              <article className="search-result" key={`${result.id}-${index}`}>
                <div className="search-result-heading">
                  <h3>
                    <Link href={`/scrapes/${result.jobId}`}>{result.title}</Link>
                  </h3>
                  <Link className="text-link" href={`/scrapes/${result.jobId}`}>
                    View scrape <Icon name="arrow" size={16} />
                  </Link>
                </div>
                <a className="search-source" href={result.url} target="_blank" rel="noopener noreferrer">
                  {result.url}
                </a>
                <p className="search-excerpt">{result.text}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
