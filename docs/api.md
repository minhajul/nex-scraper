# API reference

`apps/api` serves JSON only. In the browser, Next.js forwards same-origin `/api/*` requests to NestJS, so API keys and database credentials never reach frontend bundles.

## Authentication

Every scrape, upload, search and chat endpoint needs a signed-in session and acts only on that account's jobs, pages and chats. Content and history responses disable caching.

From the command line, sign in through the web app with a cookie jar, then send the cookie and a matching `Origin` header:

```bash
curl -c jar -H 'Origin: http://localhost:3000' -H 'content-type: application/json' \
  -d '{"email": "you@example.com", "password": "..."}' http://localhost:3000/api/auth/login
```

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | `{ "email", "password" }` → account and bearer session |
| POST | `/api/auth/login` | Same credentials → new bearer session |
| GET | `/api/auth/me` | Current account |
| POST | `/api/auth/logout` | Revoke the current session |

- Passwords need 10–128 characters and are stored as salted scrypt hashes; session tokens are stored as SHA-256 hashes.
- Direct NestJS responses contain `{ token, user, expiresIn }`. Next.js keeps the token in a seven-day HttpOnly, SameSite=Lax cookie and returns only the user to browser JavaScript. Cookie-based mutations require a matching request origin.
- Auth attempts are limited to 20 per minute per connecting IP, stored in Postgres so the limit holds across API replicas. Behind the Next.js proxy, browser attempts share the proxy's IP.
- No email verification, password reset, social login or teams. For HTTPS hosting set `COOKIE_SECURE=true` on Next.js.

## Scrapes

### `POST /api/scrape`

Creates a job and returns `202` immediately.

```bash
curl -X POST http://localhost:3000/api/scrape -b jar \
  -H 'Origin: http://localhost:3000' \
  -H 'content-type: application/json' \
  -d '{"url": "https://example.com/article"}'
```

```json
{
  "id": "abe37f95-9950-4bfc-a477-f227de4b788d",
  "status": "queued",
  "url": "https://example.com/article",
  "statusUrl": "/api/scrape/abe37f95-9950-4bfc-a477-f227de4b788d"
}
```

- Add `"mode": "crawl"` for a same-website crawl (see [Website crawls](#website-crawls)); omit it for one page.
- `400` invalid or non-public URL · `401` missing/invalid/expired auth · `502` job could not be enqueued.
- The job is saved as a queued row before `202`, and a worker claims it from there. A response lost after that means a resubmit creates a second job; there is no request deduplication.

### `GET /api/scrape/:id`

Poll for progress:

```json
{
  "id": "abe37f95-9950-4bfc-a477-f227de4b788d",
  "url": "https://example.com/article",
  "status": "completed",
  "title": "Example Article",
  "sizeBytes": 107,
  "error": null,
  "attempts": 1,
  "createdAt": "2026-09-13T06:58:07.491Z",
  "updatedAt": "2026-09-13T06:58:08.839Z",
  "finishedAt": "2026-09-13T06:58:08.839Z"
}
```

- Lifecycle: `queued` → `running` → `completed` | `failed`, with errors saved on the row. Automatic retries are disabled.
- Crawl jobs also return `kind`, `pageCount`, `pageTotal` and `warning`.
- `sizeBytes` is the stored Markdown's size. `404` for unknown ids.

### Other scrape endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/scrape?limit=25&offset=0` | Jobs, newest first (limit 1–100) |
| GET | `/api/scrape/:id/content` | `{ "markdown": "..." }`; `404` unknown, `409` not finished, `503` storage unreadable |
| POST | `/api/scrape/:id/retry` | Retry a failed job as a new job (`202`); `409` if it is not failed. The failed attempt stays in history |
| DELETE | `/api/scrape/:id` | Delete the job, its Markdown, pages and chats about it, plus the uploaded file unless a retry still uses it. `204`; `404` unknown; `409` while running |

### Website crawls

Crawls use the [Firecrawl crawl API](https://docs.firecrawl.dev/api-reference/endpoint/crawl-post): up to 25 pages, same site only (no external links or subdomains), one page at a time, each distinct page stored once.

- URLs differing only by fragment or tracking parameters (`utm_*`, `gclid`, `fbclid`, `ref`, …) count as one page; other query strings (`?page=2`) are separate. Firecrawl still fetches every variant, so tracking variants use up the budget.
- Progress shows pages collected so far; the attempted total appears at the end.
- Login-only, robots-blocked, unlinked and failed pages may be missed. A crawl with no readable pages fails.

## Uploads

`POST /api/uploads` takes up to 10 files (25 MB each) as `multipart/form-data`, any field name, and returns `202` with `accepted` jobs and `rejected` files with a reason.

- Accepted: PDF, Word (`.doc`, `.docx`), Excel (`.xls`, `.xlsx`), PowerPoint (`.ppt`, `.pptx`), OpenDocument (`.odt`, `.ods`, `.odp`), RTF, EPUB, text, Markdown and CSV. Files are checked by content, so a renamed program called `report.pdf` is refused.
- Each file becomes its own job, handled like a scrape afterwards (history, content, retry, search, ask).
- Scanned PDFs with no text layer fail with a clear message.

## Search and Ask

Every page of a completed job (one for a single page, up to 25 for a crawl) is stored in the `pages` table with a full-text index, in the same transaction that completes the job.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/search` | Rank your pages with Postgres full-text search; results include a snippet |
| POST | `/api/ask` | Ask Claude about your pages (also `/api/search/ask`) |
| GET | `/api/chats` | List your chats |
| GET | `/api/chats/:id` | A chat with its questions, answers and sources |
| DELETE | `/api/chats/:id` | Delete a chat |

**Search.** Words are stemmed (English) and OR-combined, so partial matches still rank; other scripts, such as Bangla, match as written. The first 150,000 characters of each page are indexed, keeping under Postgres's 1 MB limit; Ask still reads the whole page.

**Ask.** Each question sends the full Markdown of the best-matching pages (5 by default) to Claude as documents with citations. Answers use only those pages and carry `[n]` markers; each source shows the quoted passage.

- A question without `chatId` starts a chat (saved with its first answer; the response includes `chatId`). Send `chatId` with follow-ups and the server replays saved turns.
- Earlier pages are re-attached in their original order, so `[n]` stays stable and prompt caching applies. New pages are searched with the last two questions too, so short follow-ups still find the right pages.
- A chat holds up to 10 questions and about 300 KB of text.
- `jobId` (when starting a chat) limits it to one scrape and uses all its pages, matches first.
- If a safety classifier declines a question, the API retries on a fallback model in the same call (`fallbacks: "default"`).
- Needs `ANTHROPIC_API_KEY`; without it search still works and the Ask page explains how to enable it.

## Health

- `GET /health`: liveness, dependency-free so a database outage can't cause restart loops.
- `GET /health/ready`: readiness; checks Postgres (2s budget) and returns `503` when it is down.
