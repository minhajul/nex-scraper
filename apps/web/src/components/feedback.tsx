import type { CSSProperties, ReactNode } from "react";
import { Icon } from "./icon";
import { alert, AlertVariant, iconTile, pageLoader } from "./ui";

export function Alert({
  variant = "error",
  action,
  className = "",
  children,
}: {
  variant?: AlertVariant;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`${alert(variant, action ? "center" : "start")} ${className}`}
      role={variant === "error" ? "alert" : undefined}
    >
      <Icon name="alert" size={16} className={action ? "" : "mt-0.5"} />
      <span className="flex-1">{children}</span>
      {action}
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

export function EmptyState({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className={iconTile("lg")}>
        <Icon name="files" size={22} />
      </span>
      {title && <h3 className="mt-4 text-[15px] font-semibold">{title}</h3>}
      <div className={`${title ? "mt-1" : "mt-4"} text-[13px] text-slate-500`}>
        {children}
      </div>
    </div>
  );
}

// Soft decorative glow. A radial gradient instead of a blur filter, so it is
// free to paint and never needs its own compositing layer.
export function Glow({ color, className }: { color: string; className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute rounded-full bg-[radial-gradient(closest-side,var(--glow),transparent)] ${className}`}
      style={{ "--glow": `var(--color-${color})` } as CSSProperties}
    />
  );
}
