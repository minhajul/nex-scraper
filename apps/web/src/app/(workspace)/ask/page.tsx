import { Ask } from "@/components/ask/ask";
export const metadata = { title: "Ask AI" };

/**
 * `/ask` starts a chat about all scrapes, `/ask?scrape=<job id>` one about a
 * scrape, and `/ask?chat=<chat id>` opens a saved chat.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { scrape, chat } = await searchParams;
  const scrapeId = typeof scrape === "string" ? scrape : undefined;
  const chatId = typeof chat === "string" ? chat : undefined;
  // A link to a different chat or scrape starts the page over.
  return <Ask key={`${chatId ?? ""}:${scrapeId ?? ""}`} scrapeId={scrapeId} chatId={chatId} />;
}
