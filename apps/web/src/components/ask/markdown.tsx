// biome-ignore-all lint/suspicious/noArrayIndexKey: pieces of one answer's text, rebuilt from it and never reordered.
import { Fragment, type ReactNode } from "react";
import { inlineCode } from "../ui";

export function CitationBadge({ n }: { n: number }) {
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
        if (/^\*\*[^*]+\*\*$/.test(part))
          return (
            <strong key={i} className="font-semibold text-slate-900">
              {part.slice(2, -2)}
            </strong>
          );
        if (/^`[^`]+`$/.test(part))
          return (
            <code key={i} className={inlineCode}>
              {part.slice(1, -1)}
            </code>
          );
        const marker = /^\[(\d+)\]$/.exec(part);
        if (marker) return showMarkers ? <CitationBadge key={i} n={Number(marker[1])} /> : null;
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

/** The Markdown Claude's answers use: paragraphs, headings and lists. */
export function Markdown({ text, showMarkers = true }: { text: string; showMarkers?: boolean }) {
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
