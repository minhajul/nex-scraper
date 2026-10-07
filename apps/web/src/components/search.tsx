"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client";
import { Icon } from "./icon";

type SearchResponse = {
  query: string;
  results: { id: string; score: number; text: string; jobId: string; title: string; url: string }[];
};

export function Search() {
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setError("");
    setResponse(null);
    try {
      setResponse(await api<SearchResponse>("search", {
        method: "POST", body: JSON.stringify({ query: query.trim() }),
      }));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel search-panel" id="search">
      <div className="panel-heading">
        <h2>Search your content</h2>
        <span className="subtle">Your private library</span>
      </div>
      <form onSubmit={submit} className="search-form">
        <label htmlFor="search-query">What are you looking for?</label>
        <div className="search-controls">
          <input id="search-query" type="search" placeholder="Find pricing, features, or a topic…"
            maxLength={1000} value={query} onChange={event => setQuery(event.target.value)}
            required disabled={busy} />
          <button className="button dark" disabled={busy || !query.trim()}>
            {busy ? "Searching…" : "Search"} <Icon name="arrow" size={18} />
          </button>
        </div>
        <p className="search-hint">New scrapes appear after indexing. Older scrapes may need to be collected again.</p>
      </form>
      <div aria-live="polite" aria-busy={busy}>
        {error && <p className="notice error" role="alert">{error}</p>}
        {response && (
          <div className="search-results">
            <p className="subtle">{response.results.length ? `${response.results.length} matching passages` : "No matching content yet. Try another phrase, or wait for your recent scrapes to finish indexing."}</p>
            {response.results.map((result, index) => (
              <article className="search-result" key={`${result.id}-${index}`}>
                <div className="search-result-heading">
                  <h3><Link href={`/scrapes/${result.jobId}`}>{result.title}</Link></h3>
                  <Link className="text-link" href={`/scrapes/${result.jobId}`}>View scrape <Icon name="arrow" size={16} /></Link>
                </div>
                <a className="search-source" href={result.url} target="_blank" rel="noopener noreferrer">{result.url}</a>
                <p className="search-excerpt">{result.text}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
