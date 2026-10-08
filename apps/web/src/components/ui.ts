// Shared Tailwind class sets for patterns used across many screens.
// Variants never repeat a utility from the base, so combining them is safe.

type ButtonVariant = "dark" | "secondary";
type ButtonSize = "md" | "sm" | "none";

const buttonVariants: Record<ButtonVariant, string> = {
  dark: "bg-slate-900 text-white shadow-sm not-disabled:hover:-translate-y-px not-disabled:hover:bg-slate-800 not-disabled:hover:shadow-card not-disabled:active:translate-y-0 motion-reduce:not-disabled:hover:translate-y-0",
  secondary:
    "border border-slate-200 bg-white text-slate-700 shadow-sm disabled:cursor-default not-disabled:hover:border-slate-300 not-disabled:hover:bg-slate-50 not-disabled:hover:text-slate-900",
};

const buttonSizes: Record<ButtonSize, string> = {
  md: "gap-2 rounded-9 px-4.5 py-2.75 text-[13.5px]",
  sm: "gap-2 rounded-7 px-3.25 py-1.75 text-[12.5px]",
  none: "",
};

export function button(variant: ButtonVariant, size: ButtonSize = "md") {
  return `inline-flex items-center justify-center leading-[1.5] font-semibold transition-all duration-150 motion-reduce:transition-none ${buttonVariants[variant]} ${buttonSizes[size]}`;
}

export const textLink =
  "inline-flex items-center gap-2 text-13 font-semibold text-emerald-600";

export const eyebrow =
  "inline-flex items-center gap-2 text-11 font-[650] tracking-[0.12em] text-emerald-600";

export const spinner =
  "inline-block size-5 shrink-0 animate-spin rounded-full border-2 border-sage-350 border-t-moss-500 motion-reduce:animate-none";

export const panel =
  "mb-6.5 overflow-hidden rounded-12 border border-slate-200 bg-white shadow-card";

export const panelHeading =
  "flex items-center justify-between gap-4 border-b border-sage-150 px-6.25 py-5.5 max-md:px-5 max-md:py-4.5 max-sm:flex-col max-sm:items-start max-sm:gap-3";

export const panelTitleGroup = "flex flex-col gap-0.75";

export const panelTitle = "m-0 text-16 tracking-[-0.025em]";

export const subtle = "mt-0.75 inline-block text-12 text-slate-500";

const noticeVariants = {
  error: "my-4.5 border-rose-200 bg-red-50 text-rose-600",
  warning: "my-4.5 border-sand-200 bg-sand-50 text-sand-600",
  progress:
    "mt-4.5 mb-6.25 flex items-center gap-3.75 border-sage-300 bg-sage-150 text-sage-700",
};

export function notice(variant: keyof typeof noticeVariants) {
  return `rounded-9 border px-4.25 py-3.5 text-12 leading-[1.7] ${noticeVariants[variant]}`;
}

export const dot = "inline-block size-1.5 shrink-0 rounded-full bg-moss-600";

export const statusDot =
  "size-1.5 rounded-full bg-current shadow-[0_0_0_1.5px_currentColor]";

const badgeVariants = {
  completed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  running: "border-blue-200 bg-blue-50 text-blue-700",
  queued: "border-amber-200 bg-amber-50 text-amber-700",
  failed: "border-red-200 bg-red-50 text-red-700",
};

export function badge(status: keyof typeof badgeVariants) {
  return `inline-flex items-center gap-1.5 rounded-20 border px-2.25 py-0.75 text-11 font-semibold tracking-[0.02em] whitespace-nowrap ${badgeVariants[status]}`;
}

export const featureIcon =
  "grid size-10.25 place-items-center rounded-9 bg-sage-150 text-sage-700";

export const pageHeading = "mb-7.5 flex items-center justify-between gap-6.25";

export const pageTitle = "mt-2.5 mb-2.25 text-29 max-md:text-25";

export const empty = "px-6.25 py-11.5 text-center text-sage-450";

export const emptyText = "mt-2.25 mb-4 text-12";

export const suggestions = "flex flex-wrap items-center gap-2";

export const suggestionsLabel = "mr-0.5 text-12 font-semibold text-slate-500";

export const suggestionChip =
  "rounded-20 border border-slate-200 bg-slate-100 px-3 py-1.25 text-12 text-slate-700 transition-all duration-150 not-disabled:hover:-translate-y-px not-disabled:hover:border-emerald-200 not-disabled:hover:bg-emerald-50 not-disabled:hover:text-emerald-600";
