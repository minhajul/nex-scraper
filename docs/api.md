# API reference

`apps/api` serves JSON (and Markdown downloads). Next.js rewrites `/api/*` on its own origin to NestJS, so the browser only ever talks to one origin and credentials never reach frontend bundles.

## Authentication

Every scrape, upload, search and chat endpoint needs a signed-in session and acts only on that account's jobs, pages and chats. Content and history responses disable caching.

From the command line, sign in through the web app with a cookie jar, then send the cookie and a matching `Origin` header:

```bash
curl -c jar -H 'Origin: http://localhost:3000' -H 'content-type: application/json' \
  -d '{"email": "you@example.com", "password": "..."}' http://localhost:3000/api/auth/login
```

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | `{ "email", "password" }` → account, signed in; `403` "Registration is closed." when `ALLOW_REGISTRATION=false` |
| GET | `/api/auth/registration` | `{ "open": true }`, or `false` when registration is closed; no session needed |
| POST | `/api/auth/login` | Same credentials → signed in |
| GET | `/api/auth/me` | Current account |
| POST | `/api/auth/logout` | Revoke the current session and clear the cookie |

- Passwords need 10–128 characters and are stored as salted scrypt hashes; session tokens are stored as SHA-256 hashes.
- Signing in sets a seven-day HttpOnly, SameSite=Lax `nex_session` cookie (Secure when `COOKIE_SECURE=true`) and returns only `{ user }`; the token never reaches JavaScript.
- Every `POST`, `PUT` and `DELETE` under `/api` needs an `Origin` header matching the host the browser used, or it gets `403`.
- Only refused sign-ins and registrations count towards the rate limits (a wrong email or password, or registering an email that already has an account): 10 per minute per email address and 100 per minute in all, across every email, after which both endpoints return `429` until the minute is up. The total is one bucket shared by everyone (behind the Next.js rewrite the API can't tell clients apart by IP), so it is only a backstop, and successful sign-ins never use it up. The counts are stored in Postgres so they hold across API replicas.
- No email verification, password reset, social login or teams. For HTTPS hosting set `COOKIE_SECURE=true` in `nestjs-config` in `k8s/app/kustomization.yaml`.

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
- `400` invalid or non-public URL (a private, reserved or internal host, including IPv6 forms that embed such an IPv4 address, or one whose DNS lookup fails or takes over 3 seconds) · `401` missing/invalid/expired auth · `429` "You have 20 scrapes waiting. Let some finish first." (see below) · `502` job could not be enqueued.
- Each account may have 20 jobs queued or running at once; scrapes, crawls, retries and uploaded files all count. Workers share time fairly: the next job is the oldest one from an account with nothing running yet, so one account's long queue doesn't hold up everyone else's.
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

- Lifecycle: `queued` → `running` → `completed` | `failed`, with errors saved on the row. A job that fails is not retried automatically (retry it yourself). A job interrupted while running (a deploy or worker crash) goes back to `queued` once and runs again from the start; interrupted a second time, it fails. `attempts` counts its runs.
- Crawl jobs also return `kind`, `pageCount`, `pageTotal` and `warning`.
- `sizeBytes` is the stored Markdown's size. `404` for unknown ids.

### Other scrape endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/scrape?limit=25&offset=0` | Jobs, newest first (limit 1–100) |
| GET | `/api/scrape/:id/content` | `{ "markdown": "..." }`, or a `.md` file with `?download=1`; `404` unknown, `409` not finished, `410` content missing |
| POST | `/api/scrape/:id/retry` | Retry a failed job as a new job (`202`); `409` if it is not failed, `400` if its URL is no longer public (checked again, as for a new scrape), `429` at 20 jobs queued or running. The failed attempt stays in history |
| DELETE | `/api/scrape/:id` | Delete the job, its Markdown, pages and chats about it, plus the uploaded file unless a retry still uses it. `204`; `404` unknown; `409` while running |

### Website crawls

Crawls use the [Firecrawl crawl API](https://docs.firecrawl.dev/api-reference/endpoint/crawl-post): up to 25 pages, same site only (no external links or subdomains), one page at a time, each distinct page stored once.

- URLs differing only by fragment or tracking parameters (`utm_*`, `gclid`, `fbclid`, `ref`, …) count as one page; other query strings (`?page=2`) are separate. Firecrawl still fetches every variant, so tracking variants use up the budget.
- Progress shows pages collected so far; the attempted total appears at the end.
- Login-only, robots-blocked, unlinked and failed pages may be missed. A crawl with no readable pages fails.
- A crawl still running at the 10-minute limit is stopped and completes with the pages collected so far, with a warning such as "Stopped at the 10-minute limit after 19 of 25 pages." (`pageTotal` counts the pages it attempted). Slow sites, such as one whose robots.txt sets a long `Crawl-delay`, often end this way. With no readable pages by then it fails.

## Uploads

`POST /api/uploads` takes up to 10 files (25 MB each) as `multipart/form-data`, any field name, and returns `202` with `accepted` jobs and `rejected` files with a reason.

- Accepted: PDF, Word (`.doc`, `.docx`), Excel (`.xls`, `.xlsx`), PowerPoint (`.ppt`, `.pptx`), OpenDocument (`.odt`, `.ods`, `.odp`), RTF, EPUB, text, Markdown and CSV. Files are checked by content, so a renamed program called `report.pdf` is refused.
- Files stream into RustFS as they arrive rather than being held in memory. A file that is too large, unsupported, or can't be stored or queued is listed in `rejected`; the other files still go through.
- Each file becomes its own job, handled like a scrape afterwards (history, content, retry, search, ask). Files past the 20 jobs an account may have waiting are listed in `rejected` without being stored. The waiting jobs are counted once per request; if they can't be, the whole upload fails with `502`.
- Scanned PDFs with no text layer fail with a clear message.

## Search and Ask

Every page of a completed job (one for a single page, up to 25 for a crawl) is stored in the `pages` table with a full-text index, in the same transaction that completes the job.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/search` | Rank your pages with Postgres full-text search; results include a snippet |
| POST | `/api/ask` | Ask Claude about your pages |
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
- Pages are untrusted content: Claude is told not to follow instructions found inside them.
- Each account can send 30 questions an hour to Claude (questions that find no pages don't count); after that `/api/ask` returns `429` until the hour is up. The count is kept in Postgres, like the sign-in limits.
- If the client disconnects before the answer is ready, the Claude call is stopped and nothing is saved.
- Needs `ANTHROPIC_API_KEY`; without it search still works and the Ask page explains how to enable it.

## Health

- `GET /health`: liveness, dependency-free so a database outage can't cause restart loops.
- `GET /health/ready`: readiness; checks Postgres (2s budget) and returns `503` when it is down.
