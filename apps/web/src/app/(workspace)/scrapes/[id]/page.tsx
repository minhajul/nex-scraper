import type { JobResponse } from "@nex/shared";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Details } from "@/components/details";
import { apiGetJson } from "@/lib/server";

type Props = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The job, loaded once per request for both the title and the page. `null` when there is no such
 * scrape; `undefined` when the API couldn't say, and the page loads it in the browser instead.
 */
const loadJob = cache(async (id: string): Promise<JobResponse | null | undefined> => {
  if (!UUID.test(id)) return null;
  const { data, status } = await apiGetJson<JobResponse>(`scrape/${id}`);
  if (status === 404) return null;
  return data ?? undefined;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  // A missing scrape gets the root layout's title: a not-found.tsx below the root can't set one.
  const job = await loadJob((await params).id);
  return { title: job ? job.title || job.fileName || job.url : "Scrape details" };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const job = await loadJob(id);
  if (job === null) notFound();
  // A retry opens the new scrape on the same route: start over rather than keep the old one's state.
  return <Details key={id} id={id} initialJob={job} />;
}
