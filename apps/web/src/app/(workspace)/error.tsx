"use client";
import { ErrorView } from "@/components/error-view";
import { card } from "@/components/ui";

/** A page that fails renders here, inside the workspace, so the sidebar stays usable. */
export default function WorkspaceError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <section className={`${card} px-6 py-16 max-md:px-4 max-md:py-12`}>
      <ErrorView
        error={error}
        retry={retry}
        title="This page didn’t load."
        description="Something went wrong while loading it. Please try again, or pick another page."
      />
    </section>
  );
}
