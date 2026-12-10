"use client";
import type { Answer, SearchResponse } from "@nex/shared";
import Link from "next/link";
import { memo, type ReactNode, useMemo, useState } from "react";
import { Icon } from "../icon";
import { btn, link, resultCard, statusPill } from "../ui";
import { CitationBadge, Markdown } from "./markdown";

export function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[80%] rounded-2xl rounded-br-md bg-brand-600 px-4 py-2.5 text-[14px] leading-6 whitespace-pre-wrap wrap-anywhere text-white shadow-soft max-sm:max-w-[90%]">
        {text}
      </p>
    </div>
  );
}

export function AssistantShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100">
        <Icon name="sparkles" size={15} />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Memoized: the chat re-renders on every keystroke, and a turn is never changed once shown
 * (Chat only appends turns), so its Markdown is parsed once. */
export const AssistantMessage = memo(function AssistantMessage({ turn }: { turn: Answer }) {
  const [copied, setCopied] = useState(false);
  // With a single source, the chip below says it; a badge on every sentence is noise.
  const showMarkers = useMemo(() => new Set(turn.answer.match(/\[\d+\]/g) ?? []).size > 1, [turn.answer]);
  async function copy() {
    await navigator.clipboard.writeText(turn.answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <AssistantShell>
      <div className="group">
        <div className="rounded-2xl rounded-tl-md bg-white px-4 py-3 shadow-soft ring-1 ring-slate-200/80">
          <Markdown text={turn.answer} showMarkers={showMarkers} />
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
});

/** A page's web address as a link; an uploaded file's name as plain text. */
function SourceLink({ url, className }: { url: string; className: string }) {
  if (!/^https?:\/\//i.test(url)) return <span className={className}>{url}</span>;
  return (
    <a className={`${className} hover:text-brand-600`} href={url} target="_blank" rel="noopener noreferrer">
      {url}
    </a>
  );
}

export function Passages({ response }: { response: SearchResponse }) {
  return (
    <div className="animate-fade-up">
      <p className="mb-3 text-[13px] text-slate-500">
        {response.results.length
          ? `Found ${response.results.length} relevant ${response.results.length === 1 ? "passage" : "passages"} for “${response.query}”`
          : "No matching passages. Try different keywords."}
      </p>
      <div className="flex flex-col gap-3">
        {response.results.map((result, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: one result can repeat; the list is never reordered.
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
            <SourceLink url={result.url} className="mt-1 block text-xs wrap-anywhere text-slate-500" />
            <p className="mt-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-slate-600">
              {result.text}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
