"use client";
import { ErrorView } from "@/components/error-view";

/** Errors outside the workspace's pages, including the workspace layout itself (such as the API being down). */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6">
      <ErrorView
        error={error}
        retry={retry}
        title="We couldn’t load this page."
        description="The service may be temporarily unavailable. Please try again."
        homeHref="/"
      />
    </main>
  );
}
