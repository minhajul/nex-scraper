type SearchResultItem = {
  id: string;
  score: number;
  text: string;
  jobId: string;
  title: string;
  url: string;
};

export type SearchResponse = {
  query: string;
  results: SearchResultItem[];
};

type AskCitation = {
  /** The [n] marker of this source in the chat's answers. */
  number: number;
  id: string;
  jobId: string;
  title: string;
  url: string;
  text: string;
};

/** One saved question and answer. */
export type ChatTurn = {
  question: string;
  answer: string;
  citations: AskCitation[];
  sourceIds: string[];
};

export type AskResponse = ChatTurn & { chatId: string };

export type ChatSummary = {
  id: string;
  title: string;
  /** The scrape this chat is about, or null for all scrapes. */
  jobId: string | null;
  jobTitle: string | null;
  turnCount: number;
  updatedAt: string;
};

export type SavedChat = ChatSummary & { turns: ChatTurn[] };
