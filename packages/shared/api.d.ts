/**
 * The API's JSON responses, shared by apps/api (which builds them) and apps/web
 * (which reads them), so a change to a response is a compile error on both sides.
 *
 * Types only: import with `import type { … } from "@nex/shared"`, so nothing
 * from here reaches either app's JavaScript. Dates are ISO 8601 strings, as sent.
 */

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type JobKind = 'scrape' | 'crawl' | 'upload';

/** A scrape, crawl or upload job: GET /api/scrape (a list) and GET /api/scrape/:id. */
export interface JobResponse {
  id: string;
  url: string;
  status: JobStatus;
  kind: JobKind;
  pageCount: number;
  pageTotal: number;
  warning: string | null;
  title: string | null;
  /** For uploads: the original file name and its size in bytes. */
  fileName: string | null;
  fileSize: number | null;
  sizeBytes: number | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

/** A newly queued job, with where to poll it: POST /api/scrape and POST /api/scrape/:id/retry (202). */
export interface JobAccepted {
  id: string;
  status: JobStatus;
  url: string;
  statusUrl: string;
}

/** A completed job's Markdown: GET /api/scrape/:id/content (without ?download=1). */
export interface JobContent {
  markdown: string;
}

/** Whether new accounts can register (ALLOW_REGISTRATION): GET /api/auth/registration, no session needed. */
export interface RegistrationStatus {
  open: boolean;
}

/** What this deployment has set up: GET /api/capabilities. */
export interface Capabilities {
  /** Keyword search is always on; `model` is set when answers (Claude) are configured. */
  search: { enabled: boolean; model: string | null };
  /** File uploads need RustFS storage configured for the API. */
  uploads: { enabled: boolean };
}

/** An uploaded file queued as its own job. */
export interface UploadAccepted {
  id: string;
  status: JobStatus;
  fileName: string;
  statusUrl: string;
}

/** A file the upload left out, and why. */
export interface UploadRejected {
  fileName: string;
  reason: string;
}

/** POST /api/uploads (202). */
export interface UploadResponse {
  accepted: UploadAccepted[];
  rejected: UploadRejected[];
}

/** A matching page, with a plain-text snippet. `score` is 0-1. */
export interface SearchResult {
  id: string;
  score: number;
  text: string;
  jobId: string;
  title: string;
  url: string;
}

/** POST /api/search. */
export interface SearchResponse {
  query: string;
  results: SearchResult[];
}

/** A source an answer cites. */
export interface Citation {
  /** The [n] marker this source has in the chat's answers. */
  number: number;
  id: string;
  jobId: string;
  title: string;
  url: string;
  text: string;
}

/** One question and its answer, with the sources it cites. */
export interface Answer {
  question: string;
  answer: string;
  /** Sources cited in this answer. */
  citations: Citation[];
  /** Pages attached for this question. */
  sourceIds: string[];
}

/** POST /api/ask: the answer and the saved chat it belongs to. */
export interface AskResponse extends Answer {
  chatId: string;
}

/** A saved question and answer. */
export interface ChatTurn extends Answer {
  createdAt: string;
}

/** A saved chat: GET /api/chats (a list, most recently used first). */
export interface ChatSummary {
  id: string;
  title: string;
  /** The scrape this chat is about, or null for a chat about all scrapes. */
  jobId: string | null;
  jobTitle: string | null;
  turnCount: number;
  createdAt: string;
  updatedAt: string;
}

/** A saved chat with its questions and answers: GET /api/chats/:id. */
export interface SavedChat extends ChatSummary {
  turns: ChatTurn[];
}

/** The signed-in account: GET /api/auth/me. */
export interface User {
  id: string;
  email: string;
}

/** POST /api/auth/register and POST /api/auth/login (the session goes in an HttpOnly cookie). */
export interface AuthResponse {
  user: User;
}
