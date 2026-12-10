"use client";
import { ErrorView } from "@/components/error-view";
import "./globals.css";

/** Replaces the root layout when it fails, so it brings its own document and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong | Nex Scraper</title>
        <main className="flex min-h-screen flex-col items-center justify-center p-6">
          <ErrorView
            error={error}
            retry={retry}
            title="Something went wrong."
            description="The app couldn’t start. Please try again in a moment."
          />
        </main>
      </body>
    </html>
  );
}
