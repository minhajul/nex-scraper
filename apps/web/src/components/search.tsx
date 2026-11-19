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

/** One saved question and answer. */
type ChatTurn = {
  question: string;
  answer: string;
  citations: AskCitation[];
  sourceIds: string[];
};

type AskResponse = ChatTurn & { chatId: string };

type ChatSummary = {
  id: string;
  title: string;
  /** The scrape this chat is about, or null for all scrapes. */
  jobId: string | null;
  jobTitle: string | null;
  turnCount: number;
  updatedAt: string;
};

type SavedChat = ChatSummary & { turns: ChatTurn[] };

/** A chat holds up to this many questions (the API's limit). */
const MAX_CHAT_TURNS = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Lowercase: the web proxy only forwards lowercase ids.
const validId = (id?: string) => (id && UUID.test(id) ? id.toLowerCase() : undefined);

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

/** Which chat is shown. `nonce` changes whenever the chat panel should start over. */
type View = { chatId?: string; scope?: string; nonce: number };

const askUrl = (view: Omit<View, "nonce">) =>
  view.chatId ? `/ask?chat=${view.chatId}` : view.scope ? `/ask?scrape=${view.scope}` : "/ask";

/**
 * The Ask page: saved chats on the side, the open chat in the middle.
 * `/ask?chat=<id>` opens a saved chat; `/ask?scrape=<id>` starts one about a scrape.
 */
export function Ask({ scrapeId, chatId }: { scrapeId?: string; chatId?: string }) {
  const answersEnabled = useCapabilities().search.model !== null;
  const [view, setView] = useState<View>(() => ({ chatId: validId(chatId), scope: validId(scrapeId), nonce: 0 }));
  const [listVersion, setListVersion] = useState(0);
  const [listOpen, setListOpen] = useState(false);

  // Switching chats updates the URL in place, so the page doesn't reload.
  function show(next: Omit<View, "nonce">) {
    window.history.replaceState(null, "", askUrl(next));
    setView((current) => ({ ...next, nonce: current.nonce + 1 }));
    setListOpen(false);
  }

  return (
    <>
      {!answersEnabled && <AnswersSetup />}
      <section
        className={`${card} relative flex h-[calc(100dvh-8rem)] min-h-[480px] overflow-hidden max-md:h-[calc(100dvh-10rem)]`}
      >
        {answersEnabled && (
          <ChatList
            activeId={view.chatId}
            version={listVersion}
            open={listOpen}
            onOpen={(id) => show({ chatId: id })}
            onNew={() => show({})}
            onDeleted={(id) => {
              setListVersion((v) => v + 1);
              if (id === view.chatId) show({});
            }}
            onClose={() => setListOpen(false)}
          />
        )}
        <Chat
          key={view.nonce}
          initialChatId={view.chatId}
          scrapeId={answersEnabled ? view.scope : undefined}
          answersEnabled={answersEnabled}
          onSaved={(id) => {
            if (id !== view.chatId) {
              // A new chat was saved: give it its own URL without restarting the panel.
              window.history.replaceState(null, "", askUrl({ chatId: id }));
              setView((current) => ({ ...current, chatId: id }));
            }
            setListVersion((v) => v + 1);
          }}
          onNewChat={(scope) => show({ scope })}
          onToggleList={answersEnabled ? () => setListOpen((open) => !open) : undefined}
        />
      </section>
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

/** What a scrape-scoped chat is about, in words. */
const scopeNoun = (kind: Job["kind"] | null) =>
  kind === "crawl" ? "website" : kind === "upload" ? "file" : kind === "scrape" ? "page" : "source";

const ago = (value: string) => {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

function ChatList({
  activeId,
  version,
  open,
  onOpen,
  onNew,
  onDeleted,
  onClose,
}: {
  activeId?: string;
  version: number;
  open: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDeleted: (id: string) => void;
  /** Phones show the list over the chat; this returns to the chat. */
  onClose: () => void;
}) {
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<ChatSummary[]>("chats?limit=50")
      .then((list) => {
        setChats(list);
        setError("");
      })
      .catch((err: Error) => setError(err.message));
  }, [version]);

  async function remove(chat: ChatSummary) {
    if (!window.confirm(`Delete the chat “${chat.title}”?`)) return;
    try {
      await api(`chats/${chat.id}`, { method: "DELETE" });
      onDeleted(chat.id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <aside
      className={`${open ? "flex" : "hidden"} absolute inset-0 z-20 w-full flex-col border-r border-slate-200/70 bg-white md:static md:flex md:w-64 md:shrink-0 md:bg-slate-50/60`}
      aria-label="Saved chats"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 px-4 py-3">
        <span className="flex items-center gap-1">
          <button type="button" className={`${btn("ghost", "icon")} md:hidden`} onClick={onClose} aria-label="Back to chat" title="Back to chat">
            <Icon name="back" size={16} />
          </button>
          <span className="text-[13px] font-semibold text-slate-700">Chats</span>
        </span>
        <button type="button" className={btn("secondary", "sm")} onClick={onNew}>
          <Icon name="plus" size={14} /> New chat
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {error && <p className="px-2 py-1 text-xs text-red-600">{error}</p>}
        {!chats && !error && (
          <p className="flex items-center gap-2 px-2 py-2 text-xs text-slate-500">
            <span className={loader} /> Loading chats…
          </p>
        )}
        {chats?.length === 0 && (
          <p className="px-2 py-2 text-xs leading-relaxed text-slate-500">
            No saved chats yet. Questions you ask are saved here automatically.
          </p>
        )}
        <ul className="flex flex-col gap-0.5">
          {chats?.map((chat) => (
            <li key={chat.id} className="group relative">
              <button
                type="button"
                onClick={() => onOpen(chat.id)}
                aria-current={chat.id === activeId ? "page" : undefined}
                className={`flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 pr-8 text-left transition-colors ${
                  chat.id === activeId ? "bg-brand-50 ring-1 ring-brand-100" : "hover:bg-slate-100/80"
                }`}
              >
                <span className={`w-full truncate text-[13px] ${chat.id === activeId ? "font-semibold text-brand-800" : "font-medium text-slate-800"}`}>
                  {chat.title}
                </span>
                <span className="flex w-full items-center gap-1.5 truncate text-[11px] text-slate-400">
                  {chat.jobId && (
                    <span className="inline-flex min-w-0 items-center gap-1 truncate" title={chat.jobTitle ?? undefined}>
                      <Icon name="files" size={11} />
                      <span className="truncate">{chat.jobTitle ?? "Scrape"}</span>
                      <span>·</span>
                    </span>
                  )}
                  <span className="shrink-0">{ago(chat.updatedAt)}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => void remove(chat)}
                className="absolute top-2 right-1.5 grid size-6 place-items-center rounded-md text-xs text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-slate-200/70 hover:text-slate-700 focus:opacity-100"
                title="Delete chat"
                aria-label={`Delete chat ${chat.title}`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function Chat({
  initialChatId,
  scrapeId,
  answersEnabled,
  onSaved,
  onNewChat,
  onToggleList,
}: {
  initialChatId?: string;
  scrapeId?: string;
  answersEnabled: boolean;
  onSaved: (chatId: string) => void;
  onNewChat: (scope?: string) => void;
  onToggleList?: () => void;
}) {
  const [mode, setMode] = useState<Mode>(answersEnabled ? "chat" : "search");
  const [chatId, setChatId] = useState(initialChatId);
  const [loadingChat, setLoadingChat] = useState(Boolean(initialChatId));
  // The scrape this chat is about: from the URL for a new chat, from the saved chat otherwise.
  const [scope, setScope] = useState(scrapeId);
  const [scopeTitle, setScopeTitle] = useState<string | null>(null);
  const [scopeKind, setScopeKind] = useState<Job["kind"] | null>(null);
  const [scopeError, setScopeError] = useState("");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const chatFull = turns.length >= MAX_CHAT_TURNS;
  const chatting = mode === "chat";

  useEffect(() => {
    if (!initialChatId) return;
    api<SavedChat>(`chats/${initialChatId}`)
      .then((chat) => {
        setTurns(chat.turns);
        setScope(chat.jobId ?? undefined);
        if (chat.jobId) setScopeTitle(chat.jobTitle);
      })
      .catch((err: Error) => {
        setError(err.message);
        setChatId(undefined);
      })
      .finally(() => setLoadingChat(false));
  }, [initialChatId]);

  // The scraped page, website or file this chat is about.
  useEffect(() => {
    if (!scope) return;
    api<Job>(`scrape/${scope}`)
      .then((job) => {
        setScopeTitle(job.title || job.fileName || job.url);
        setScopeKind(job.kind);
      })
      .catch((err: Error) => setScopeError(err.message));
  }, [scope]);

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
    if (!q || busy || loadingChat || (chatting && chatFull)) return;
    setBusy(true);
    setError("");
    try {
      if (chatting) {
        setPending(q);
        setInput("");
        const res = await api<AskResponse>("ask", {
          method: "POST",
          body: JSON.stringify({ question: q, ...(chatId ? { chatId } : scope ? { jobId: scope } : {}) }),
        });
        setTurns((all) => [...all, res]);
        setChatId(res.chatId);
        onSaved(res.chatId);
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

  const empty = chatting ? !turns.length && !pending && !loadingChat : !searchResponse;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-3 max-sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          {onToggleList && (
            <button type="button" className={`${btn("secondary", "icon")} md:hidden`} onClick={onToggleList} title="Saved chats" aria-label="Show chats">
              <Icon name="chat" size={16} />
            </button>
          )}
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 max-sm:hidden">
            <Icon name={scope ? "files" : chatting ? "sparkles" : "search"} size={17} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold text-slate-900">
              {!chatting ? "Search" : turns[0]?.question ? turns[0].question : scope ? `Chat with this ${scopeNoun(scopeKind)}` : "Ask AI"}
            </h1>
            <p className="truncate text-xs text-slate-500">
              {chatting && scope ? (
                <>
                  {scopeError ? (
                    <span className="text-red-600">{scopeError}</span>
                  ) : (
                    <Link className="hover:text-brand-700" href={`/scrapes/${scope}`}>
                      {scopeTitle ?? "Loading…"}
                    </Link>
                  )}
                  {" · "}
                  <button type="button" className="font-medium text-brand-600 hover:text-brand-800" onClick={() => onNewChat()}>
                    Chat with all scrapes
                  </button>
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
          {answersEnabled && (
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
            <button type="button" className={`${btn("secondary", "sm")} md:hidden`} onClick={() => onNewChat(scope)} disabled={busy}>
              <Icon name="plus" size={14} /> New
            </button>
          )}
        </div>
      </header>

      <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-6 max-sm:px-3" aria-live="polite" aria-busy={busy || loadingChat}>
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          {chatting && loadingChat && (
            <p className="inline-flex items-center gap-2 self-center py-10 text-[13px] text-slate-500">
              <span className={loader} /> Loading chat…
            </p>
          )}

          {empty && (
            <EmptyState
              chatting={chatting}
              scopeTitle={scope ? (scopeTitle ?? `this ${scopeNoun(scopeKind)}`) : undefined}
              suggestions={scope ? SCRAPE_SUGGESTIONS : LIBRARY_SUGGESTIONS}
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
                    : scope
                      ? `Ask anything about this ${scopeNoun(scopeKind)}…`
                      : "Ask anything about your scrapes…"
            }
            maxLength={1000}
            value={input}
            disabled={busy || loadingChat || (chatting && chatFull)}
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
            disabled={busy || loadingChat || !input.trim() || (chatting && chatFull)}
            title={chatting ? "Send" : "Search"}
            aria-label={chatting ? "Send" : "Search"}
          >
            {busy ? <span className={loader} /> : <Icon name={chatting ? "arrow" : "search"} size={16} />}
          </button>
        </div>
        <p className="mx-auto mt-2 max-w-3xl px-1 text-[11px] text-slate-400">
          {chatting
            ? `Enter to send, Shift+Enter for a new line. Chats are saved automatically${turns.length ? ` · ${turns.length}/${MAX_CHAT_TURNS} questions` : ""}.`
            : "Keyword search over your scraped pages."}
        </p>
      </form>
    </div>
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

function AssistantMessage({ turn }: { turn: ChatTurn }) {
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
          {/* With a single source, the chip below says it; a badge on every sentence is noise. */}
          <Markdown text={turn.answer} showMarkers={new Set(turn.answer.match(/\[\d+\]/g) ?? []).size > 1} />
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
    <span className="relative -top-[0.35em] ml-0.5 inline-grid h-3.5 min-w-3.5 place-items-center rounded-sm bg-brand-100/80 px-0.5 text-[9.5px] leading-none font-semibold text-brand-700">
      {n}
    </span>
  );
}

/** Inline Markdown: **bold**, `code` and [n] citation markers. Rendered as React text, never as HTML. */
function Inline({ text, showMarkers = true }: { text: string; showMarkers?: boolean }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
        if (/^`[^`]+`$/.test(part)) return <code key={i} className={inlineCode}>{part.slice(1, -1)}</code>;
        const marker = /^\[(\d+)\]$/.exec(part);
        if (marker) return showMarkers ? <CitationBadge key={i} n={Number(marker[1])} /> : null;
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

/** The Markdown Claude's answers use: paragraphs, headings and lists. */
function Markdown({ text, showMarkers = true }: { text: string; showMarkers?: boolean }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className={`${list.ordered ? "list-decimal" : "list-disc"} flex flex-col gap-1 pl-5`}>
        {list.items.map((item, i) => (
          <li key={i}>
            <Inline text={item} showMarkers={showMarkers} />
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
          <Inline text={heading[1]} showMarkers={showMarkers} />
        </p>,
      );
    } else if (line.trim()) {
      blocks.push(
        <p key={blocks.length}>
          <Inline text={line} showMarkers={showMarkers} />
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
          ? `Found ${response.results.length} relevant ${response.results.length === 1 ? "passage" : "passages"} for “${response.query}”`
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
