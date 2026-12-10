// Shared Tailwind class sets for patterns used across many screens.
// Variants never repeat a utility from the base, so combining them is safe.
// Call sites only add layout (margin, width, responsive visibility); anything
// that would conflict with a base utility belongs in a variant here instead.

type Variant = "primary" | "secondary" | "ghost" | "inverse" | "danger";
type Size = "lg" | "md" | "sm" | "icon" | "toolbar";

const variants: Record<Variant, string> = {
  primary: "bg-brand-600 text-white shadow-glow not-disabled:hover:bg-brand-700 not-disabled:active:bg-brand-800",
  secondary:
    "bg-white text-slate-700 shadow-soft ring-1 ring-slate-200 ring-inset not-disabled:hover:bg-slate-50 not-disabled:hover:text-slate-900",
  ghost: "text-slate-600 not-disabled:hover:bg-slate-100 not-disabled:hover:text-slate-900",
  // For use on brand-colored surfaces.
  inverse: "bg-white text-brand-700 shadow-soft not-disabled:hover:bg-brand-50",
  // Destructive actions such as deleting.
  danger:
    "bg-white text-rose-600 shadow-soft ring-1 ring-rose-200 ring-inset not-disabled:hover:bg-rose-50 not-disabled:hover:text-rose-700",
};

const sizes: Record<Size, string> = {
  lg: "h-12 gap-2 rounded-xl px-5 text-[15px]",
  md: "h-10 gap-2 rounded-xl px-4 text-sm",
  sm: "h-8 gap-1.5 rounded-lg px-3 text-[13px]",
  icon: "size-8 rounded-lg",
  // Labelled on desktop, icon-only on small screens (hide the label with max-md:sr-only).
  toolbar: "h-8 gap-1.5 rounded-lg px-3 text-[13px] max-md:w-8 max-md:px-0",
};

export function btn(variant: Variant = "primary", size: Size = "md") {
  return `inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${sizes[size]}`;
}

export const link =
  "inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 transition-colors hover:text-brand-800";

export const backLink =
  "inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:text-slate-900";

export const pill =
  "inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200/70";

export const field =
  "block w-full rounded-xl border-0 bg-white px-4 py-2.5 text-sm text-slate-900 shadow-soft ring-1 ring-slate-200 transition-shadow ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-brand-400 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500";

export const fieldLabel = "mb-1.5 block text-[13px] font-medium text-slate-700";

const loaderBase = "inline-block shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent";

// Inherits the surrounding text color, sized for buttons.
export const loader = `${loaderBase} size-4 opacity-80`;

// Standalone page or panel spinner.
export const pageLoader = `${loaderBase} size-5 text-brand-500`;

export const card = "rounded-2xl border border-slate-200/70 bg-white shadow-soft";

export const cardHeader =
  "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-slate-100 px-6 py-4.5 max-sm:px-4";

export const cardTitle = "text-[15px] font-semibold";

export const cardDescription = "mt-0.5 text-[13px] text-slate-500";

const tileTones = {
  brand: "bg-brand-50 text-brand-600 ring-brand-100",
  danger: "bg-rose-50 text-rose-500 ring-rose-100",
  white: "bg-white text-brand-600 shadow-soft ring-brand-100",
};

const tileSizes = {
  sm: "size-8 rounded-lg",
  md: "size-10 rounded-xl",
  lg: "size-12 rounded-xl",
};

export function iconTile(size: keyof typeof tileSizes = "md", tone: keyof typeof tileTones = "brand") {
  return `grid shrink-0 place-items-center ring-1 ${tileSizes[size]} ${tileTones[tone]}`;
}

export const pageTitle = "text-2xl font-bold tracking-tight sm:text-[28px]";

export const pageDescription = "mt-1.5 text-sm text-slate-500";

const alertVariants = {
  error: "bg-rose-50 text-rose-700 ring-rose-200/70",
  warning: "bg-amber-50 text-amber-800 ring-amber-200/70",
  info: "bg-brand-50 text-brand-800 ring-brand-200/70",
};

export type AlertVariant = keyof typeof alertVariants;

export function alert(variant: AlertVariant, align: "start" | "center" = "start") {
  return `flex gap-3 rounded-xl px-4 py-3 text-[13px] leading-relaxed ring-1 ${
    align === "center" ? "items-center" : "items-start"
  } ${alertVariants[variant]}`;
}

const statusVariants = {
  completed: { pill: "bg-emerald-50 text-emerald-700 ring-emerald-600/15", dot: "bg-emerald-500" },
  running: { pill: "bg-sky-50 text-sky-700 ring-sky-600/15", dot: "bg-sky-500 animate-pulse-dot" },
  queued: { pill: "bg-amber-50 text-amber-700 ring-amber-600/20", dot: "bg-amber-500" },
  failed: { pill: "bg-rose-50 text-rose-700 ring-rose-600/15", dot: "bg-rose-500" },
};

export type StatusVariant = keyof typeof statusVariants;

export function statusPill(variant: StatusVariant) {
  return `inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${statusVariants[variant].pill}`;
}

export function statusDot(variant: StatusVariant) {
  return `size-1.5 rounded-full ${statusVariants[variant].dot}`;
}

export const chipRow = "flex flex-wrap items-center gap-2";

export const chipRowLabel = "mr-1 text-xs text-slate-500";

export const chip =
  "rounded-full bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200 transition-colors not-disabled:hover:bg-brand-50 not-disabled:hover:text-brand-700 not-disabled:hover:ring-brand-200";

type SegmentSize = "md" | "sm";

/** A row of mutually exclusive options. "sm" is as tall as `btn(…, "sm")` and toolbar buttons, to sit beside them. */
export function segmented(size: SegmentSize = "md") {
  return `inline-flex items-center bg-slate-100/80 ring-1 ring-slate-200/60 ring-inset ${
    size === "sm" ? "h-8 gap-0.5 rounded-lg p-0.5" : "gap-1 rounded-xl p-1"
  }`;
}

export function segment(selected: boolean, size: SegmentSize = "md") {
  return `inline-flex items-center justify-center text-[13px] font-medium transition-colors ${
    size === "sm" ? "h-7 gap-1.5 rounded-md px-2.5" : "gap-2 rounded-lg px-3.5 py-1.5"
  } ${selected ? "bg-white text-slate-900 shadow-soft ring-1 ring-slate-200/70" : "text-slate-500 hover:text-slate-800"}`;
}

export const inlineCode = "rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600";

// Bordered result card used in search answers and passage lists.
export const resultCard = "rounded-xl border border-slate-200/80 bg-white transition-colors hover:border-brand-200";
