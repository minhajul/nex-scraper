"use client";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { btn, iconTile } from "@/components/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
      <span className={`${iconTile} size-14 bg-rose-50 text-rose-500 ring-rose-100`}>
        <Icon name="alert" size={24} />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight">
        We couldn’t load this page.
      </h1>
      <p className="mt-2 max-w-sm text-sm text-slate-500">
        The service may be temporarily unavailable. Please try again.
      </p>
      <div className="mt-8 flex gap-3">
        <button className={btn("primary")} onClick={reset}>
          <Icon name="retry" size={16} /> Try again
        </button>
        <Link className={btn("secondary")} href="/">
          Go home
        </Link>
      </div>
    </main>
  );
}
