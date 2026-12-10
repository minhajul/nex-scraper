"use client";
import type { Answer, AskResponse, JobKind, JobResponse, SavedChat, SearchResponse } from "@nex/shared";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { LONG_TIMEOUT_MS } from "@/lib/api-url";
import { api } from "@/lib/client";
import { Alert } from "../feedback";
import { Icon } from "../icon";
import { btn, loader, segment, segmented } from "../ui";
import { CHAT_LIST_ID } from "./chat-list";
import { EmptyState, LIBRARY_SUGGESTIONS, SCRAPE_SUGGESTIONS } from "./empty-state";
import { AssistantMessage, AssistantShell, Passages, UserMessage } from "./messages";

type Mode = "chat" | "search";

const MODES = [
  ["chat", "sparkles", "Chat"],
  ["search", "search", "Search"],
] as const;

/** A chat holds up to this many questions (the API's limit). */
const MAX_CHAT_TURNS = 10;

/** What a scrape-scoped chat is about, in words. */
const scopeNoun = (kind: JobKind | null) =>
  kind === "crawl" ? "website" : kind === "upload" ? "file" : kind === "scrape" ? "page" : "source";

export function Chat({
  initialChatId,
  scrapeId,
  answersEnabled,
  onSaved,
  onNewChat,
  onToggleList,
  listOpen = false,
}: {
  initialChatId?: string;
  scrapeId?: string;
  answersEnabled: boolean;
  onSaved: (chatId: string) => void;
  onNewChat: (scope?: string) => void;
  onToggleList?: () => void;
  /** Whether the saved chats are shown over this chat (phones only). */
  listOpen?: boolean;
}) {
  const [mode, setMode] = useState<Mode>(answersEnabled ? "chat" : "search");
  const [chatId, setChatId] = useState(initialChatId);
  const [loadingChat, setLoadingChat] = useState(Boolean(initialChatId));
  // The scrape this chat is about: from the URL for a new chat, from the saved chat otherwise.
  const [scope, setScope] = useState(scrapeId);
  const [scopeTitle, setScopeTitle] = useState<string | null>(null);
  const [scopeKind, setScopeKind] = useState<JobKind | null>(null);
  const [scopeError, setScopeError] = useState("");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Answer[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Read out by screen readers when an answer or results arrive. Errors are alerts of their own.
  const [announcement, setAnnouncement] = useState("");
  const listToggle = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  // The question or search in flight. Leaving this chat (New chat, or opening another one) unmounts
  // this panel and aborts it, so a late answer can't point the URL and sidebar back at this chat.
  const sending = useRef<AbortController | null>(null);
  useEffect(() => () => sending.current?.abort(), []);
  const chatFull = turns.length >= MAX_CHAT_TURNS;
  const chatting = mode === "chat";

  // Closing the saved chats (Back or Escape) returns focus to the button that opened them.
  const listWasOpen = useRef(listOpen);
  useEffect(() => {
    if (listWasOpen.current && !listOpen) listToggle.current?.focus();
    listWasOpen.current = listOpen;
  }, [listOpen]);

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
    api<JobResponse>(`scrape/${scope}`)
      .then((job) => {
        setScopeTitle(job.title || job.fileName || job.url);
        setScopeKind(job.kind);
      })
      .catch((err: Error) => setScopeError(err.message));
  }, [scope]);

  // Keep the newest message in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll again whenever a message, answer or error appears.
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns.length, pending, error, searchResponse]);

  // Grow the composer with its text, up to about six lines.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resize whenever the text changes.
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  async function send(text?: string) {
    const q = (text ?? input).trim();
    if (!q || busy || loadingChat || (chatting && chatFull)) return;
    sending.current = new AbortController();
    const { signal } = sending.current;
    setBusy(true);
    setError("");
    setAnnouncement("");
    try {
      if (chatting) {
        setPending(q);
        setInput("");
        const res = await api<AskResponse>("ask", {
          method: "POST",
          body: JSON.stringify({ question: q, ...(chatId ? { chatId } : scope ? { jobId: scope } : {}) }),
          signal,
          // Claude can take minutes to read whole pages.
          timeout: LONG_TIMEOUT_MS,
        });
        // This chat was closed while waiting: don't point the URL and sidebar back at it.
        if (signal.aborted) return;
        setTurns((all) => [...all, res]);
        setChatId(res.chatId);
        setAnnouncement("Answer ready");
        onSaved(res.chatId);
      } else {
        setSearchResponse(null);
        const res = await api<SearchResponse>("search", {
          method: "POST",
          body: JSON.stringify({ query: q }),
          signal,
        });
        setSearchResponse(res);
        const count = res.results.length;
        setAnnouncement(count ? `${count} ${count === 1 ? "result" : "results"} found` : "No results found");
      }
    } catch (err) {
      // Aborted because this chat was closed: there is nothing to show.
      if (!signal.aborted) {
        setError((err as Error).message);
        if (chatting) setInput(q);
      }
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
            <button
              ref={listToggle}
              type="button"
              className={`${btn("secondary", "icon")} md:hidden`}
              onClick={onToggleList}
              title="Saved chats"
              aria-label="Saved chats"
              aria-expanded={listOpen}
              aria-controls={CHAT_LIST_ID}
            >
              <Icon name="chat" size={16} />
            </button>
          )}
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 max-sm:hidden">
            <Icon name={scope ? "files" : chatting ? "sparkles" : "search"} size={17} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold text-slate-900">
              {!chatting
                ? "Search"
                : turns[0]?.question
                  ? turns[0].question
                  : scope
                    ? `Chat with this ${scopeNoun(scopeKind)}`
                    : "Ask AI"}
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
                  <button
                    type="button"
                    className="font-medium text-brand-600 hover:text-brand-800"
                    onClick={() => onNewChat()}
                  >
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
            <fieldset className={segmented}>
              <legend className="sr-only">Mode</legend>
              {MODES.map(([key, icon, label]) => (
                <label
                  key={key}
                  className={`${segment(mode === key)} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-brand-400`}
                >
                  <input
                    type="radio"
                    name="ask-mode"
                    value={key}
                    className="sr-only"
                    checked={mode === key}
                    onChange={() => {
                      setMode(key);
                      setError("");
                      setAnnouncement("");
                    }}
                  />
                  <Icon name={icon} size={14} /> {label}
                </label>
              ))}
            </fieldset>
          )}
          {chatting && turns.length > 0 && (
            <button
              type="button"
              className={`${btn("secondary", "sm")} md:hidden`}
              onClick={() => onNewChat(scope)}
              disabled={busy}
            >
              <Icon name="plus" size={14} /> New
            </button>
          )}
        </div>
      </header>

      <p className="sr-only" role="status">
        {announcement}
      </p>

      <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-6 max-sm:px-3" aria-busy={busy || loadingChat}>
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
              // biome-ignore lint/suspicious/noArrayIndexKey: chat turns are only ever appended.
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
            type="submit"
            className={btn("primary", "icon")}
            disabled={busy || loadingChat || !input.trim() || (chatting && chatFull)}
            title={chatting ? "Send" : "Search"}
            aria-label={chatting ? "Send" : "Search"}
          >
            {busy ? <span className={loader} /> : <Icon name={chatting ? "arrow" : "search"} size={16} />}
          </button>
        </div>
        <p className="mx-auto mt-2 max-w-3xl px-1 text-[11px] text-slate-500">
          {chatting
            ? `Enter to send, Shift+Enter for a new line. Chats are saved automatically${turns.length ? ` · ${turns.length}/${MAX_CHAT_TURNS} questions` : ""}.`
            : "Keyword search over your scraped pages."}
        </p>
      </form>
    </div>
  );
}
