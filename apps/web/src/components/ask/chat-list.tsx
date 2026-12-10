"use client";
import type { ChatSummary } from "@nex/shared";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { ConfirmDialog } from "../confirm-dialog";
import { Icon } from "../icon";
import { btn, loader } from "../ui";

/** The list's id, for the toggle that shows it on phones (aria-controls). */
export const CHAT_LIST_ID = "saved-chats";

const ago = (value: string) => {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

export function ChatList({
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
  // The chat to delete, kept while the dialog closes so its title doesn't blank out.
  const [toDelete, setToDelete] = useState<ChatSummary | null>(null);
  const [confirming, setConfirming] = useState(false);
  const backButton = useRef<HTMLButtonElement>(null);

  // On phones the list opens over the chat: move focus into it.
  useEffect(() => {
    if (open) backButton.current?.focus();
  }, [open]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` reloads the list after a chat is saved or deleted.
  useEffect(() => {
    api<ChatSummary[]>("chats?limit=50")
      .then((list) => {
        setChats(list);
        setError("");
      })
      .catch((err: Error) => setError(err.message));
  }, [version]);

  async function remove(chat: ChatSummary) {
    setConfirming(false);
    try {
      await api(`chats/${chat.id}`, { method: "DELETE" });
      onDeleted(chat.id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <aside
        id={CHAT_LIST_ID}
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
        className={`${open ? "flex" : "hidden"} absolute inset-0 z-20 w-full flex-col border-r border-slate-200/70 bg-white md:static md:flex md:w-64 md:shrink-0 md:bg-slate-50/60`}
        aria-label="Saved chats"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 px-4 py-3">
          <span className="flex items-center gap-1">
            <button
              ref={backButton}
              type="button"
              className={`${btn("ghost", "icon")} md:hidden`}
              onClick={onClose}
              aria-label="Back to chat"
              title="Back to chat"
            >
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
                  <span
                    className={`w-full truncate text-[13px] ${chat.id === activeId ? "font-semibold text-brand-800" : "font-medium text-slate-800"}`}
                  >
                    {chat.title}
                  </span>
                  <span className="flex w-full items-center gap-1.5 truncate text-[11px] text-slate-500">
                    {chat.jobId && (
                      <span
                        className="inline-flex min-w-0 items-center gap-1 truncate"
                        title={chat.jobTitle ?? undefined}
                      >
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
                  onClick={() => {
                    setToDelete(chat);
                    setConfirming(true);
                  }}
                  // Always shown on phones and tablets, where there is no hover; on hover or focus on larger screens.
                  className="absolute top-2 right-1.5 grid size-6 place-items-center rounded-md text-xs text-slate-500 transition-opacity hover:bg-slate-200/70 hover:text-slate-700 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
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
      {/* Outside the list, so Escape in the dialog doesn't also close the list. */}
      <ConfirmDialog
        open={confirming}
        title={`Delete the chat “${toDelete?.title ?? ""}”?`}
        onConfirm={() => toDelete && void remove(toDelete)}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
