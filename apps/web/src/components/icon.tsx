import type { CSSProperties } from "react";

const paths = {
  arrow: "M5 12h14m-6-6 6 6-6 6",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  files:
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5",
  check: "m5 12 4 4L19 6",
  clock: "M12 8v4l3 3M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  retry: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
  logout: "M9 21H4V3h5M9 12h12m-5-5 5 5-5 5",
  download: "M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  globe:
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18",
  sparkles:
    "m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z",
  search: "M21 21l-6-6m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0z",
  external:
    "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3",
  refresh:
    "M4 4v5h.582m15.356 2A8.001 8.001 0 0 0 4.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 0 1-15.357-2m15.357 2H15",
  database:
    "M21 6c0 1.66-4 3-9 3s-9-1.34-9-3 4-3 9-3 9 1.34 9 3zM3 6v6c0 1.66 4 3 9 3s9-1.34 9-3V6M3 12v6c0 1.66 4 3 9 3s9-1.34 9-3v-6",
  cpu: "M4 4h16v16H4zM9 9h6v6H9zM9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 15h3M1 9h3M1 15h3",
};

export function Icon({
  name,
  size = 20,
  className,
  style,
}: {
  name: keyof typeof paths;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
    >
      <path d={paths[name]} />
    </svg>
  );
}

const brandSizes = {
  nav: {
    text: "text-22 max-md:text-20",
    mark: "size-7.75 text-25",
  },
  sidebar: {
    text: "text-21 max-md:text-18",
    mark: "size-7.75 text-25 max-md:size-6.5 max-md:text-21",
  },
  footer: {
    text: "text-16",
    mark: "size-6.25 text-20",
  },
};

export function Brand({
  size = "nav",
  className = "",
}: {
  size?: keyof typeof brandSizes;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center font-display leading-none font-[750] tracking-[-1px] whitespace-nowrap ${brandSizes[size].text} ${className}`}
    >
      <span
        className={`mr-2.25 inline-flex items-center justify-center rounded-9 bg-slate-900 pr-0.75 italic tracking-[-3px] text-mint-100 ${brandSizes[size].mark}`}
      >
        n
      </span>
      nex
      <span className="font-medium">scraper</span>
      <span className="ml-1.75 rounded-4 border border-sage-300 px-1 py-0.75 font-sans text-8 font-medium tracking-normal text-sage-600">
        AI
      </span>
    </span>
  );
}
