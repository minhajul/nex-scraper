"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Icon } from "./icon";
import { btn, iconTile, inlineCode } from "./ui";

/**
 * The body of the app's error pages (error.tsx, global-error.tsx). Logs the error, and shows its
 * digest, when it has one, as a reference that matches the server's logs.
 */
export function ErrorView({
  error,
  retry,
  title,
  description,
  homeHref,
}: {
  error: unknown;
  /** Next's `retry`: fetches and renders the failed segment again. */
  retry: () => void;
  title: string;
  description: string;
  /** Adds a link out, for pages shown without the workspace's navigation. */
  homeHref?: string;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <div className="flex flex-col items-center text-center">
      <span className={iconTile("lg", "danger")}>
        <Icon name="alert" size={24} />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight">{title}</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-500">{description}</p>
      {digest && (
        <p className="mt-3 text-xs text-slate-400">
          Reference <code className={`${inlineCode} ml-1`}>{digest}</code>
        </p>
      )}
      <div className="mt-8 flex gap-3">
        <button type="button" className={btn("primary")} onClick={() => retry()}>
          <Icon name="retry" size={16} /> Try again
        </button>
        {homeHref && (
          <Link className={btn("secondary")} href={homeHref}>
            Go home
          </Link>
        )}
      </div>
    </div>
  );
}
