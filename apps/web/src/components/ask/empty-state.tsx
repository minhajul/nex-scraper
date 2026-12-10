"use client";
import { Icon } from "../icon";
import { chip } from "../ui";

export const LIBRARY_SUGGESTIONS = [
  "What is this website or product about?",
  "List the key features and capabilities",
  "What are the pricing tiers or options?",
];

export const SCRAPE_SUGGESTIONS = [
  "Summarize this in a few bullet points",
  "What are the most important details?",
  "What questions does this page answer?",
];

export function EmptyState({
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
