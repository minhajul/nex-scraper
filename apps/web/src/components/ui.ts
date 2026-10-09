// Shared Tailwind class sets for patterns used across many screens.
// Variants never repeat a utility from the base, so combining them is safe.

type Variant = "primary" | "secondary" | "ghost";
type Size = "lg" | "md" | "sm";

const variants: Record<Variant, string> = {
  primary:
    "bg-brand-600 text-white shadow-glow not-disabled:hover:bg-brand-700 not-disabled:active:bg-brand-800",
  secondary:
    "bg-white text-slate-700 shadow-soft ring-1 ring-slate-200 ring-inset not-disabled:hover:bg-slate-50 not-disabled:hover:text-slate-900",
  ghost:
    "text-slate-600 not-disabled:hover:bg-slate-100 not-disabled:hover:text-slate-900",
};

const sizes: Record<Size, string> = {
  lg: "h-12 gap-2 rounded-xl px-5 text-[15px]",
  md: "h-10 gap-2 rounded-xl px-4 text-sm",
  sm: "h-8 gap-1.5 rounded-lg px-3 text-[13px]",
};

export function btn(variant: Variant = "primary", size: Size = "md") {
  return `inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${sizes[size]}`;
}

export const link =
  "inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 transition-colors hover:text-brand-800";

export const pill =
  "inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200/70 backdrop-blur";

export const field =
  "block w-full rounded-xl border-0 bg-white px-4 py-2.5 text-sm text-slate-900 shadow-soft ring-1 ring-slate-200 transition-shadow ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-brand-400 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500";

export const fieldLabel = "mb-1.5 block text-[13px] font-medium text-slate-700";

export const loader =
  "inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent opacity-80";

export const card =
  "rounded-2xl border border-slate-200/70 bg-white shadow-soft";

export const cardHeader =
  "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-slate-100 px-6 py-4.5 max-sm:px-4";

export const cardTitle = "text-[15px] font-semibold";

export const cardDescription = "mt-0.5 text-[13px] text-slate-500";

export const iconTile =
  "grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100";

export const pageTitle =
  "text-2xl font-bold tracking-tight sm:text-[28px]";

export const pageDescription = "mt-1.5 text-sm text-slate-500";

const alertVariants = {
  error: "bg-rose-50 text-rose-700 ring-rose-200/70",
  warning: "bg-amber-50 text-amber-800 ring-amber-200/70",
  info: "bg-brand-50 text-brand-800 ring-brand-200/70",
};

export function alert(variant: keyof typeof alertVariants) {
  return `flex items-start gap-3 rounded-xl px-4 py-3 text-[13px] leading-relaxed ring-1 ${alertVariants[variant]}`;
}

const statusVariants = {
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  running: "bg-sky-50 text-sky-700 ring-sky-600/15",
  queued: "bg-amber-50 text-amber-700 ring-amber-600/20",
  failed: "bg-rose-50 text-rose-700 ring-rose-600/15",
};

export function status(variant: keyof typeof statusVariants) {
  return `inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${statusVariants[variant]}`;
}

export const chip =
  "rounded-full bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200 transition-colors not-disabled:hover:bg-brand-50 not-disabled:hover:text-brand-700 not-disabled:hover:ring-brand-200";

export const segmented =
  "inline-flex items-center gap-1 rounded-xl bg-slate-100/80 p-1 ring-1 ring-slate-200/60 ring-inset";

export function segment(selected: boolean) {
  return `inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-all ${
    selected
      ? "bg-white text-slate-900 shadow-soft ring-1 ring-slate-200/70"
      : "text-slate-500 hover:text-slate-800"
  }`;
}

export const emptyState =
  "flex flex-col items-center px-6 py-14 text-center";
