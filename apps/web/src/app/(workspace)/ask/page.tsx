import { Ask } from "@/components/search";
export const metadata = { title: "Ask AI" };

/** `/ask` chats about all scrapes; `/ask?scrape=<job id>` chats about one. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { scrape } = await searchParams;
  return <Ask scrapeId={typeof scrape === "string" ? scrape : undefined} />;
}
