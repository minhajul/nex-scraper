"use client";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Job } from "@/lib/client";
import { Alert } from "./feedback";
import { useCapabilities } from "./capabilities";
import { btn, card, chip, inlineCode, link, loader, resultCard, segment, segmented, statusPill } from "./ui";
import { Icon } from "./icon";

type Mode = "chat" | "search";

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
  /** The [n] marker of this source in the chat's answers. */
  number: number;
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
  /** Pages attached for this question, sent back with follow-ups. */
  sourceIds: string[];
};

/** The API accepts up to this many earlier turns in one chat. */
const MAX_CHAT_TURNS = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIBRARY_SUGGESTIONS = [
  "What is this website or product about?",
  "List the key features and capabilities",
  "What are the pricing tiers or options?",
];

const SCRAPE_SUGGESTIONS = [
  "Summarize this in a few bullet points",
  "What are the most important details?",
  "What questions does this page answer?",
];

/** The Ask page: a chat about all scrapes, or about one when `scrapeId` is set. */
export function Ask({ scrapeId }: { scrapeId?: string }) {
  const answersEnabled = useCapabilities().search.model !== null;
  // Lowercase: the web proxy only forwards lowercase ids.
  const scope = scrapeId && UUID.test(scrapeId) ? scrapeId.toLowerCase() : undefined;
  return (
    <>
      {!answersEnabled && <AnswersSetup />}
      {/* A new scope starts a new chat. */}
      <Chat key={scope ?? "all"} scrapeId={answersEnabled ? scope : undefined} answersEnabled={answersEnabled} />
    </>
  );
}

function AnswersSetup() {
  return (
    <Alert variant="warning" className="mb-4">
      AI answers aren’t set up yet. Add your Anthropic API key to the{" "}
      <code className={inlineCode}>anthropic-credentials</code> secret and redeploy. Keyword search
      below works without it.
    </Alert>
  );
}

function Chat({ scrapeId, answersEnabled }: { scrapeId?: string; answersEnabled: boolean }) {
  const [mode, setMode] = useState<Mode>(answersEnabled ? "chat" : "search");
  const [scrape, setScrape] = useState<Job | null>(null);
  const [scrapeError, setScrapeError] = useState("");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<AskResponse[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const chatFull = turns.length >= MAX_CHAT_TURNS;
  const chatting = mode === "chat";

  useEffect(() => {
    if (!scrapeId) return;
    api<Job>(`scrape/${scrapeId}`)
      .then(setScrape)
      .catch((err: Error) => setScrapeError(err.message));
  }, [scrapeId]);

  // Keep the newest message in view.
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns.length, pending, error, searchResponse]);

  // Grow the composer with its text, up to about six lines.
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  async function send(text?: string) {
    const q = (text ?? input).trim();
    if (!q || busy || (chatting && chatFull)) return;
    setBusy(true);
    setError("");
    try {
      if (chatting) {
        setPending(q);
        setInput("");
        const res = await api<AskResponse>("ask", {
          method: "POST",
          body: JSON.stringify({
            question: q,
            ...(scrapeId ? { jobId: scrapeId } : {}),
            history: turns.map(({ question, answer, sourceIds }) => ({ question, answer, sourceIds })),
          }),
        });
        setTurns((all) => [...all, res]);
      } else {
        setSearchResponse(null);
        setSearchResponse(
          await api<SearchResponse>("search", { method: "POST", body: JSON.stringify({ query: q }) }),
        );
      }
    } catch (err) {
      setError((err as Error).message);
      if (chatting) setInput(q);
    } finally {
      setBusy(false);
      setPending(null);
      textarea.current?.focus();
    }
  }

  function newChat() {
    setTurns([]);
    setError("");
    setInput("");
    textarea.current?.focus();
  }

  const scopeTitle = scrape?.title || scrape?.url;
  const empty = chatting ? !turns.length && !pending : !searchResponse;

  return (
    <section
      className={`${card} flex h-[calc(100dvh-8rem)] min-h-[480px] flex-col overflow-hidden max-md:h-[calc(100dvh-10rem)]`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-3 max-sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <Icon name={scrapeId ? "files" : chatting ? "sparkles" : "search"} size={17} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold text-slate-900">
              {scrapeId ? "Chat with this scrape" : chatting ? "Ask AI" : "Search"}
            </h1>
            <p className="truncate text-xs text-slate-500">
              {scrapeId ? (
                <>
                  {scrapeError ? (
                    <span className="text-red-600">{scrapeError}</span>
                  ) : (
                    <Link className="hover:text-brand-700" href={`/scrapes/${scrapeId}`}>
                      {scopeTitle ?? "Loading scrape…"}
                    </Link>
                  )}
                  {" · "}
                  <Link className="font-medium text-brand-600 hover:text-brand-800" href="/ask">
                    Chat with all scrapes
                  </Link>
                </>
              ) : chatting ? (
                "Answers with sources from everything you’ve scraped"
              ) : (
                "Keyword search across everything you’ve scraped"
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {answersEnabled && !scrapeId && (
            <div className={segmented} role="tablist" aria-label="Mode">
              {(
                [
                  ["chat", "sparkles", "Chat"],
                  ["search", "search", "Passages"],
                ] as const
              ).map(([key, icon, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mode === key}
                  className={segment(mode === key)}
                  onClick={() => {
                    setMode(key);
                    setError("");
                  }}
                >
                  <Icon name={icon} size={14} /> {label}
                </button>
              ))}
            </div>
          )}
          {chatting && turns.length > 0 && (
            <button type="button" className={btn("secondary", "sm")} onClick={newChat} disabled={busy}>
              <Icon name="plus" size={14} /> New chat
            </button>
          )}
        </div>
      </header>

      <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-6 max-sm:px-3" aria-live="polite" aria-busy={busy}>
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          {empty && (
            <EmptyState
              chatting={chatting}
              scopeTitle={scrapeId ? (scopeTitle ?? "this scrape") : undefined}
              suggestions={scrapeId ? SCRAPE_SUGGESTIONS : LIBRARY_SUGGESTIONS}
              disabled={busy}
              onPick={(text) => void send(text)}
            />
          )}

          {chatting &&
            turns.map((turn, index) => (
              <Fragment key={index}>
                <UserMessage text={turn.question} />
                <AssistantMessage turn={turn} />
              </Fragment>
            ))}

          {chatting && pending && (
            <>
              <UserMessage text={pending} />
              <AssistantShell>
                <p className="inline-flex items-center gap-2 py-1 text-[13px] text-slate-500">
                  <span className={loader} /> Reading your pages…
                </p>
              </AssistantShell>
            </>
          )}

          {!chatting && searchResponse && <Passages response={searchResponse} />}

          {error && <Alert>{error}</Alert>}
        </div>
      </div>

      <form
        className="border-t border-slate-200/70 bg-white/70 px-5 py-4 max-sm:px-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl bg-white p-2 shadow-soft ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-brand-400">
          <textarea
            ref={textarea}
            rows={1}
            className="max-h-42 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:text-slate-500"
            placeholder={
              !chatting
                ? "Search your scraped pages by keyword…"
                : chatFull
                  ? "This chat is full. Start a new chat to keep asking."
                  : turns.length
                    ? "Ask a follow-up question…"
                    : scrapeId
                      ? "Ask anything about this scrape…"
                      : "Ask anything about your scrapes…"
            }
            maxLength={1000}
            value={input}
            disabled={busy || (chatting && chatFull)}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
            aria-label={chatting ? "Message" : "Search query"}
          />
          <button
            className={btn("primary", "icon")}
            disabled={busy || !input.trim() || (chatting && chatFull)}
            title={chatting ? "Send" : "Search"}
            aria-label={chatting ? "Send" : "Search"}
          >
            {busy ? <span className={loader} /> : <Icon name={chatting ? "arrow" : "search"} size={16} />}
          </button>
        </div>
        <p className="mx-auto mt-2 max-w-3xl px-1 text-[11px] text-slate-400">
          {chatting
            ? `Enter to send, Shift+Enter for a new line. Answers use only your scraped pages${turns.length ? ` · ${turns.length}/${MAX_CHAT_TURNS} questions` : ""}.`
            : "Keyword search over your scraped pages."}
        </p>
      </form>
    </section>
  );
}

function EmptyState({
  chatting,
  scopeTitle,
  suggestions,
  disabled,
  onPick,
}: {
  chatting: boolean;
  scopeTitle?: string;
  suggestions: string[];
  disabled: boolean;
  onPick: (text: string) => void;
}) {
  return (
    <div className="flex flex-col items-center py-10 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
        <Icon name={chatting ? "sparkles" : "search"} size={22} />
      </span>
      <h2 className="mt-4 text-base font-semibold text-slate-900">
        {chatting
          ? scopeTitle
            ? `Ask anything about ${scopeTitle}`
            : "Ask anything about your scrapes"
          : "Search your scraped pages"}
      </h2>
      <p className="mt-1 max-w-md text-[13px] text-slate-500">
        {chatting
          ? "Claude answers from your pages and cites the passages it used. Ask follow-up questions in the same chat."
          : "Find passages by keyword across everything you’ve scraped."}
      </p>
      {chatting && (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {suggestions.map((text) => (
            <button key={text} type="button" className={chip} disabled={disabled} onClick={() => onPick(text)}>
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[80%] rounded-2xl rounded-br-md bg-brand-600 px-4 py-2.5 text-[14px] leading-6 whitespace-pre-wrap wrap-anywhere text-white shadow-soft max-sm:max-w-[90%]">
        {text}
      </p>
    </div>
  );
}

function AssistantShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100">
        <Icon name="sparkles" size={15} />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function AssistantMessage({ turn }: { turn: AskResponse }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(turn.answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <AssistantShell>
      <div className="group">
        <div className="rounded-2xl rounded-tl-md bg-white px-4 py-3 shadow-soft ring-1 ring-slate-200/80">
          <Markdown text={turn.answer} />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {turn.citations.map((c) => (
            <Link
              key={`${c.id}-${c.number}`}
              href={`/scrapes/${c.jobId}`}
              title={c.text}
              className="inline-flex max-w-64 items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200 transition-colors hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-200"
            >
              <CitationBadge n={c.number} />
              <span className="truncate">{c.title}</span>
            </Link>
          ))}
          <button
            type="button"
            className={`${btn("ghost", "sm")} h-6 px-2 text-xs opacity-70 group-hover:opacity-100`}
            onClick={() => void copy()}
            title="Copy answer"
          >
            <Icon name={copied ? "check" : "copy"} size={12} /> {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {turn.citations.length > 0 && (
          <details className="mt-2 text-[13px]">
            <summary className="cursor-pointer text-xs text-slate-500 select-none hover:text-slate-800">
              Show quoted passages
            </summary>
            <div className="mt-2 flex flex-col gap-2">
              {turn.citations.map((c) => (
                <article key={`${c.id}-${c.number}`} className={`${resultCard} px-3.5 py-2.5`}>
                  <div className="flex items-center gap-2">
                    <CitationBadge n={c.number} />
                    <SourceLink url={c.url} className="truncate text-xs text-slate-500" />
                  </div>
                  <p className="mt-1.5 leading-relaxed whitespace-pre-wrap text-slate-600">“{c.text}”</p>
                </article>
              ))}
            </div>
          </details>
        )}
      </div>
    </AssistantShell>
  );
}

/** A page's web address as a link; an uploaded file's name as plain text. */
function SourceLink({ url, className }: { url: string; className: string }) {
  if (!/^https?:\/\//i.test(url)) return <span className={className}>{url}</span>;
  return (
    <a className={`${className} hover:text-brand-600`} href={url} target="_blank" rel="noopener noreferrer">
      {url}
    </a>
  );
}

function CitationBadge({ n }: { n: number }) {
  return (
    <span className="inline-grid h-4 min-w-4 place-items-center rounded bg-brand-50 px-1 align-[1px] text-[10px] font-semibold text-brand-700 ring-1 ring-brand-100">
      {n}
    </span>
  );
}

/** Inline Markdown: **bold**, `code` and [n] citation markers. Rendered as React text, never as HTML. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
        if (/^`[^`]+`$/.test(part)) return <code key={i} className={inlineCode}>{part.slice(1, -1)}</code>;
        const marker = /^\[(\d+)\]$/.exec(part);
        if (marker) return <CitationBadge key={i} n={Number(marker[1])} />;
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

/** The Markdown Claude's answers use: paragraphs, headings and lists. */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className={`${list.ordered ? "list-decimal" : "list-disc"} flex flex-col gap-1 pl-5`}>
        {list.items.map((item, i) => (
          <li key={i}>
            <Inline text={item} />
          </li>
        ))}
      </Tag>,
    );
    list = null;
  };
  for (const line of text.split("\n")) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push(item[1]);
      continue;
    }
    flush();
    if (heading) {
      blocks.push(
        <p key={blocks.length} className="font-semibold text-slate-900">
          <Inline text={heading[1]} />
        </p>,
      );
    } else if (line.trim()) {
      blocks.push(
        <p key={blocks.length}>
          <Inline text={line} />
        </p>,
      );
    }
  }
  flush();
  return <div className="flex flex-col gap-2.5 text-[14.5px] leading-7 text-slate-700">{blocks}</div>;
}

function Passages({ response }: { response: SearchResponse }) {
  return (
    <div className="animate-fade-up">
      <p className="mb-3 text-[13px] text-slate-500">
        {response.results.length
          ? `Found ${response.results.length} relevant passages for “${response.query}”`
          : "No matching passages. Try different keywords."}
      </p>
      <div className="flex flex-col gap-3">
        {response.results.map((result, index) => (
          <article className={`${resultCard} px-5 py-4 max-sm:px-4`} key={`${result.id}-${index}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`${statusPill("completed")} shrink-0`}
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
            <SourceLink url={result.url} className="mt-1 block text-xs wrap-anywhere text-slate-400" />
            <p className="mt-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-slate-600">
              {result.text}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
