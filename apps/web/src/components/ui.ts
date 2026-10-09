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

// ---- Legacy helpers, removed once every screen is migrated. ----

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

export const empty = "px-6.25 py-11.5 text-center text-sage-450";

export const emptyText = "mt-2.25 mb-4 text-12";

export const suggestions = "flex flex-wrap items-center gap-2";

export const suggestionsLabel = "mr-0.5 text-12 font-semibold text-slate-500";

export const suggestionChip =
  "rounded-20 border border-slate-200 bg-slate-100 px-3 py-1.25 text-12 text-slate-700 transition-all duration-150 not-disabled:hover:-translate-y-px not-disabled:hover:border-emerald-200 not-disabled:hover:bg-emerald-50 not-disabled:hover:text-emerald-600";
