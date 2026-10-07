"use client";
import Link from "next/link";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="error-page">
      <h1>We couldn’t load this page.</h1>
      <p>The service may be temporarily unavailable. Please try again.</p>
      <button className="button dark" onClick={reset}>
        Try again
      </button>
      <Link className="text-link" href="/">
        Go home
      </Link>
    </main>
  );
}
