import { type CSSProperties, memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { inlineCode } from "../ui";

export function CitationBadge({ n }: { n: number }) {
  return (
    <span className="relative -top-[0.35em] ml-0.5 inline-grid h-3.5 min-w-3.5 place-items-center rounded-sm bg-brand-100/80 px-0.5 text-[9.5px] leading-none font-semibold text-brand-700">
      <span className="sr-only">Source </span>
      {n}
    </span>
  );
}

// The few Markdown syntax tree (mdast) fields the plugin below touches.
type MdNode = {
  type: string;
  value?: string;
  alt?: string | null;
  url?: string;
  title?: string | null;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown>; hChildren?: unknown[] };
};

type Markers = "badge" | "hide" | "text";

/** Turns `[n]` in text into citation badges (or drops them, or leaves them as text), marks
 * inline code, and turns images into links so nothing loads a third-party URL by itself. */
function remarkAnswer({ markers }: { markers: Markers }) {
  // A hidden marker takes the space before it along, so no gap is left before the full stop.
  const pattern = markers === "hide" ? /\s*\[(\d+)\]/g : /\[(\d+)\]/g;

  function citations(value: string): MdNode[] {
    const out: MdNode[] = [];
    let last = 0;
    for (const match of value.matchAll(pattern)) {
      if (match.index > last) out.push({ type: "text", value: value.slice(last, match.index) });
      if (markers === "badge")
        out.push({
          type: "citation",
          data: { hName: "sup", hProperties: { dataCitation: match[1] }, hChildren: [] },
        });
      last = match.index + match[0].length;
    }
    if (last < value.length) out.push({ type: "text", value: value.slice(last) });
    return out;
  }

  function walk(node: MdNode, inLink: boolean) {
    if (!node.children) return;
    const linked = inLink || node.type === "link" || node.type === "linkReference";
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type === "text" && child.value && markers !== "text") return citations(child.value);
      if (child.type === "inlineCode") return [{ ...child, data: { hProperties: { dataInline: "" } } }];
      if (child.type === "image" || child.type === "imageReference") {
        const label: MdNode = { type: "text", value: child.alt || "Image" };
        // A link can't hold another link, so an image inside one is just its alt text.
        if (linked) return [label];
        const data = { hProperties: { dataImage: "" } };
        if (child.type === "imageReference") return [{ ...child, type: "linkReference", children: [label], data }];
        return [{ type: "link", url: child.url, title: child.title, children: [label], data }];
      }
      walk(child, linked);
      return [child];
    });
  }

  return (tree: MdNode) => walk(tree, false);
}

/** Only web and email links survive; anything else (javascript:, relative paths…) renders as text. */
function safeUrl(url: string): string | null {
  return /^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : null;
}

type Size = "compact" | "document";

const sizes: Record<
  Size,
  { root: string; h1: string; h2: string; h3: string; h4: string; codeBlock: string; table: string }
> = {
  compact: {
    root: "flex flex-col gap-2.5 text-[14.5px] leading-7 text-slate-700",
    h1: "text-base font-semibold text-slate-900",
    h2: "text-[15px] font-semibold text-slate-900",
    h3: "font-semibold text-slate-900",
    h4: "font-semibold text-slate-900",
    codeBlock: "text-xs leading-6",
    table: "text-[13px]",
  },
  document: {
    root: "flex flex-col gap-4 text-[15px] leading-7 text-slate-700",
    h1: "mt-2 text-2xl font-bold tracking-tight first:mt-0",
    h2: "mt-3 text-xl font-semibold first:mt-0",
    h3: "mt-2 text-lg font-semibold first:mt-0",
    h4: "mt-1 text-base font-semibold first:mt-0",
    codeBlock: "text-[12.5px] leading-6",
    table: "text-[13.5px]",
  },
};

function align(style: CSSProperties | undefined): string {
  if (style?.textAlign === "center") return "text-center";
  if (style?.textAlign === "right") return "text-right";
  return "";
}

function components(size: Size): Components {
  const s = sizes[size];
  return {
    h1: ({ node, ...props }) => <h2 {...props} className={s.h1} />,
    h2: ({ node, ...props }) => <h3 {...props} className={s.h2} />,
    h3: ({ node, ...props }) => <h4 {...props} className={s.h3} />,
    h4: ({ node, ...props }) => <h5 {...props} className={s.h4} />,
    h5: ({ node, ...props }) => <h6 {...props} className={s.h4} />,
    h6: ({ node, ...props }) => <h6 {...props} className={s.h4} />,
    strong: ({ node, ...props }) => <strong {...props} className="font-semibold text-slate-900" />,
    em: ({ node, ...props }) => <em {...props} className="italic" />,
    del: ({ node, ...props }) => <del {...props} className="text-slate-500 line-through" />,
    ul: ({ node, className, ...props }) => (
      <ul {...props} className={`${className === "contains-task-list" ? "" : "list-disc pl-5"} flex flex-col gap-1`} />
    ),
    ol: ({ node, className, ...props }) => <ol {...props} className="flex list-decimal flex-col gap-1 pl-5" />,
    // Loose items wrap their text in paragraphs; nested lists sit just under their item.
    li: ({ node, className, ...props }) => (
      <li
        {...props}
        className={`pl-0.5 marker:text-slate-400 [&>ol]:mt-1 [&>p+p]:mt-2 [&>ul]:mt-1 ${className === "task-list-item" ? "list-none" : ""}`}
      />
    ),
    input: ({ node, ...props }) => <input {...props} disabled className="mr-2 align-middle accent-brand-600" />,
    blockquote: ({ node, ...props }) => (
      <blockquote {...props} className="flex flex-col gap-2 border-l-2 border-brand-200 pl-3.5 text-slate-600" />
    ),
    hr: ({ node, ...props }) => <hr {...props} className="border-slate-200" />,
    // Only inline code (marked by the plugin) gets the chip; a code block's lives in its <pre>.
    code: ({ node, className, ...props }) =>
      node?.properties.dataInline === undefined ? <code {...props} /> : <code {...props} className={inlineCode} />,
    pre: ({ node, ...props }) => (
      <pre
        {...props}
        className={`overflow-x-auto rounded-xl bg-slate-50 px-4 py-3 font-mono text-slate-700 ring-1 ring-slate-200/70 ${s.codeBlock}`}
      />
    ),
    table: ({ node, ...props }) => (
      <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200/70">
        <table {...props} className={`w-full border-collapse text-left ${s.table}`} />
      </div>
    ),
    // Column alignment arrives as an inline style; a class keeps style attributes out of the page.
    th: ({ node, style, ...props }) => (
      <th
        {...props}
        className={`bg-slate-50 px-3 py-2 font-semibold whitespace-nowrap text-slate-900 ${align(style)}`}
      />
    ),
    td: ({ node, style, ...props }) => (
      <td {...props} className={`border-t border-slate-100 px-3 py-2 align-top ${align(style)}`} />
    ),
    // urlTransform has already dropped any href that isn't safe.
    a: ({ node, href, children, title }) => {
      if (!href) return <span>{children}</span>;
      const image = node?.properties.dataImage !== undefined;
      return (
        <a
          href={href}
          title={image ? `Image: ${href}` : (title ?? undefined)}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="font-medium text-brand-600 underline decoration-brand-200 underline-offset-2 wrap-anywhere transition-colors hover:text-brand-800 hover:decoration-brand-400"
        >
          {image && <span className="text-slate-400">Image: </span>}
          {children}
        </a>
      );
    },
    // The plugin turns images into links; this only catches any that slip past it.
    img: ({ alt }) => <span>{alt}</span>,
    sup: ({ node, children, ...props }) => {
      const n = node?.properties.dataCitation;
      return n === undefined ? <sup {...props}>{children}</sup> : <CitationBadge n={Number(n)} />;
    },
  };
}

const compactComponents = components("compact");
const documentComponents = components("document");

function render(text: string, markers: Markers, size: Size) {
  return (
    <div className={sizes[size].root}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkAnswer, { markers }]]}
        components={size === "compact" ? compactComponents : documentComponents}
        urlTransform={(url) => safeUrl(url)}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/** Claude's answers: GitHub-flavoured Markdown with `[n]` citation markers, compact for a chat bubble.
 * Raw HTML is shown as text, never rendered. Memoized: it is parsed again only when its props change. */
export const Markdown = memo(function Markdown({ text, showMarkers = true }: { text: string; showMarkers?: boolean }) {
  return render(text, showMarkers ? "badge" : "hide", "compact");
});

/** A whole scraped document (up to about 1 MB), with slightly larger type and real heading sizes.
 * Its `[n]` are the page's own footnote marks, so they stay as text. Memoized, so the page's own
 * re-renders (Copy, the delete dialog…) don't parse it again. */
export const MarkdownDocument = memo(function MarkdownDocument({ text }: { text: string }) {
  return render(text, "text", "document");
});
