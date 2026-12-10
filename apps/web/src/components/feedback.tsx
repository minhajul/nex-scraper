import type { ComponentProps, ReactNode } from "react";
import { Icon } from "./icon";
import { type AlertVariant, alert, btn, iconTile, pageLoader } from "./ui";

/** A notice. With `onRetry` it has a Try again button, disabled while `retrying`. */
export function Alert({
  variant = "error",
  onRetry,
  retrying = false,
  className = "",
  id,
  children,
}: {
  variant?: AlertVariant;
  /** For an input's aria-describedby. */
  id?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      className={`${alert(variant, onRetry ? "center" : "start")} ${className}`}
      role={variant === "error" ? "alert" : undefined}
    >
      <Icon name="alert" size={16} className={onRetry ? "" : "mt-0.5"} />
      <span className="flex-1">{children}</span>
      {onRetry && (
        <button type="button" className={btn("secondary", "sm")} onClick={onRetry} disabled={retrying}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center" role="status">
      <span className={pageLoader} />
      <p className="mt-3 text-[13px] text-slate-500">{label}</p>
    </div>
  );
}

/** Stands in for content there isn't (yet). A `danger` one is announced as an alert. */
export function EmptyState({
  title,
  tone = "brand",
  icon = "files",
  action,
  children,
}: {
  title?: string;
  tone?: "brand" | "danger";
  icon?: ComponentProps<typeof Icon>["name"];
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center" role={tone === "danger" ? "alert" : undefined}>
      <span className={iconTile("lg", tone)}>
        <Icon name={icon} size={22} />
      </span>
      {title && <h3 className="mt-4 text-[15px] font-semibold">{title}</h3>}
      <div className={`${title ? "mt-1" : "mt-4"} max-w-md text-[13px] text-slate-500`}>{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Stands in for content that failed to load, with a way to try again. */
export function ErrorState({
  title,
  onRetry,
  retrying = false,
  children,
}: {
  title: string;
  onRetry: () => void;
  retrying?: boolean;
  children: ReactNode;
}) {
  return (
    <EmptyState
      title={title}
      tone="danger"
      icon="alert"
      action={
        <button type="button" className={btn("secondary", "sm")} onClick={onRetry} disabled={retrying}>
          <Icon name="retry" size={14} className={retrying ? "animate-spin motion-reduce:animate-none" : ""} />
          {retrying ? "Trying again…" : "Try again"}
        </button>
      }
    >
      {children}
    </EmptyState>
  );
}

// Classes, not a style attribute: the Content-Security-Policy allows no inline styles.
const glows = {
  white: "[--glow:var(--color-white)]",
  "brand-100": "[--glow:var(--color-brand-100)]",
  "brand-200": "[--glow:var(--color-brand-200)]",
  "sky-100": "[--glow:var(--color-sky-100)]",
  "sky-300": "[--glow:var(--color-sky-300)]",
  "pink-100": "[--glow:var(--color-pink-100)]",
};

// Soft decorative glow. A radial gradient instead of a blur filter, so it is
// free to paint and never needs its own compositing layer.
export function Glow({ color, className }: { color: keyof typeof glows; className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute rounded-full bg-[radial-gradient(closest-side,var(--glow),transparent)] ${glows[color]} ${className}`}
    />
  );
}
