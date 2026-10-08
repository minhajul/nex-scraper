"use client";
import Link from "next/link";
import { button, textLink } from "@/components/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 p-7.5 text-center">
      <h1>We couldn’t load this page.</h1>
      <p>The service may be temporarily unavailable. Please try again.</p>
      <button className={button("dark")} onClick={reset}>
        Try again
      </button>
      <Link className={textLink} href="/">
        Go home
      </Link>
    </main>
  );
}
