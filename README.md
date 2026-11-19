# NexScraper

Self-hosted data-scraping platform with a **Next.js frontend** for email/password accounts, URL submission and private scrape history: a **NestJS API gateway** that accepts scrape requests and queues them, a **worker** that drives **Firecrawl Local** (a single Rust binary running beside it) and stores the **Markdown** in **PostgreSQL**, which also holds job state, the queue and the search index.

## Architecture

```
        Next.js (apps/web :3000) / API client
               │  POST /api/scrape { "url": "..." }
               │  ◀── 202 { id, statusUrl }  (immediately)
               ▼
     ┌───────────────────┐  enqueue   ┌──────────────────────┐
     │  NestJS API       │ ─────────▶ │ pg-boss queue        │
     │  apps/api  :3000  │            │ + jobs table         │
     └─────────┬─────────┘            │ (Postgres :5432)     │
               │  GET /api/scrape/:id └──────────┬───────────┘
               │   (poll status)                 │ consume
               ▼                                 ▼
     ┌─────────────────────────────────────────────────────┐
     │ scraper-worker pod                                  │
     │ ┌───────────────────┐  scrape  ┌──────────────────┐ │
     │ │  worker           │ ───────▶ │ firecrawl-local  │─┼──▶ external websites
     │ │  apps/api:worker  │ loopback │ sidecar  :3002   │ │
     │ └─────────┬─────────┘          └──────────────────┘ │
     └───────────┼─────────────────────────────────────────┘
                 │  save Markdown + pages (one transaction)
                 ▼
          Postgres (jobs, pages + full-text index)
```

| Component | Role | In-cluster DNS |
|---|---|---|
| Next.js (`apps/web`) | Landing, authentication, dashboard, history and content pages; same-origin API proxy | `nex-web:3000` |
| NestJS API (`apps/api`) | JSON endpoints, accounts, sessions, job ownership and queue publication | `nestjs-api.nex-scraper.svc.cluster.local:3000` |
| Scraper worker (entrypoint of `apps/api`) | Consumes the queue: Firecrawl scrape → Markdown and pages saved in Postgres | `deployment/scraper-worker` (no HTTP) |
| [Firecrawl Local](https://docs.firecrawl.dev/quickstarts/firecrawl-local) (`apps/firecrawl-local`) | Scrapes and crawls external sites into Markdown; v2 API, no database or queue | Sidecar of `scraper-worker`, `127.0.0.1:3002` inside the pod only |
| [RustFS](https://rustfs.com) (`k8s/rustfs.yaml`) | Self-hosted S3-compatible storage for uploaded files; reachable only by the API and worker | `rustfs.nex-scraper.svc.cluster.local:9000` |
| PostgreSQL 16 | Accounts, sessions, `jobs` (with the scraped Markdown), `pages` (searchable pages) and the pg-boss queue | `postgres.nex-scraper.svc.cluster.local:5432` |

The existing Kubernetes manifests retain the pgvector-capable PostgreSQL image, but the application does not enable or require the vector extension. Schema startup uses an advisory lock; versioned migrations can be added when changes require data backfills or rollbacks.

Everything runs in the `nex-scraper` namespace, and all data lives in its PostgreSQL volume. No external storage or Cloudflare account is needed.

## Quick start

Optionally, to get AI answers on the Ask page, copy the credentials template and add your Anthropic API key (scraping and search work without it):

```bash
cp k8s/secrets.local.yaml.example k8s/secrets.local.yaml
```

Start Docker and your local Kubernetes cluster, then run:

```bash
make run
```

Requires Docker, `kubectl`, OpenSSL and Kubernetes 1.29 or newer (the worker uses a native sidecar container; `deploy.sh` checks this). The `make scrape` helper and local builds also use Node.js 22 or newer. The setup supports OrbStack (your current cluster), kind and minikube, with a default StorageClass. For kind, the `kind` CLI is also needed; for minikube, its CLI is needed. The selected Kubernetes context is printed before setup.

This command builds the application and Firecrawl Local images, makes them available to the cluster, applies your optional Anthropic key, generates the remaining credentials, deploys PostgreSQL, starts Next.js, the API and the worker with its Firecrawl Local sidecar, and forwards the web app to **http://localhost:3000**. No `.env` file, manual image edits, or separate API-key generation is needed. The first startup downloads images and compiles Firecrawl Local, which can take several minutes; later builds reuse the Docker cache.

Open **http://localhost:3000** and create an email/password account. No API key is needed in the browser.

For the existing command-line workflow, in another terminal:

```bash
make scrape URL=https://example.com
```

The command reads the API key from Kubernetes automatically. To poll the returned job:

```bash
curl -H "Authorization: Bearer $(make -s key)" http://localhost:3000/api/scrape/<job-id>
```

`make key` shows the key for another client. A configured key in `k8s/nestjs.yaml` is honored on first setup; otherwise a random key is generated. Existing Kubernetes secrets are reused on subsequent runs. Keys are not printed during setup or written into tracked files.

Press Ctrl+C to stop forwarding. Kubernetes keeps the application running and preserves the database and stored files. Run `make run` again after code changes to rebuild and update, or `make forward` to reconnect without rebuilding. `make deploy` performs the same build and deployment without forwarding.

To compile the application locally:

```bash
make build
```

This installs locked dependencies when needed and compiles the API, worker and Next.js frontend. `make start` builds first and starts Next.js; local execution needs the environment described below.

## Web interface

With `make run` running, open **http://localhost:3000**:

- `/`: landing page.
- `/register` and `/login`: email/password authentication. Passwords require 10–128 characters.
- `/dashboard`: submit a single page, a same-website crawl of up to 25 pages, or upload your own documents.
- `/scrapes`: private history, paginated in groups of 25.
- `/scrapes/:id`: live progress, metadata, errors and stored Markdown with Copy, Download and Delete.
- Failed scrapes have a **Retry scrape** button. Retry creates a new job; the failed attempt stays in history.

The browser stays signed in with a seven-day HttpOnly, SameSite=Lax session cookie. Sign-out revokes the server session. Passwords use salted scrypt hashes; session tokens are stored as SHA-256 hashes in PostgreSQL. Cookie-based mutations require a matching request origin.

`apps/api` serves JSON only. Next.js forwards same-origin `/api/*` requests to NestJS; API keys and database credentials are never injected into frontend bundles. Each email account only sees its own jobs, including content and retries. Existing jobs and API-key submissions remain accessible through the trusted operator API key, which can access all jobs. No old jobs are assigned to new accounts.

This POC supports registration and sign-in, without email verification, password reset, social login, or team management. Keep it on your local cluster. For HTTPS hosting, set `COOKIE_SECURE=true` on Next.js; local HTTP uses `false`.

Website mode uses the [Firecrawl crawl API](https://docs.firecrawl.dev/api-reference/endpoint/crawl-post) and is bounded to 25 pages, excludes external links and subdomains, fetches one page at a time, and stores each distinct page once. URLs that differ only by a fragment or by tracking parameters (`utm_*`, `gclid`, `fbclid`, `ref` and similar) count as one page; other query strings, such as `?id=2` or `?page=2`, are separate pages. Firecrawl Local still fetches every variant, so tracking variants use part of the 25-page budget. Progress shows pages collected so far; the attempted total appears when the crawl completes. It does not guarantee every page is discoverable or accessible: login-only, robots-blocked, unlinked and failed pages may be omitted. A crawl with no readable pages fails.

To submit website mode through the API, send `{ "url": "https://example.com/", "mode": "crawl" }` to `POST /api/scrape`. Omitting `mode` keeps single-page behavior. Status includes `kind`, `pageCount`, `pageTotal` and `warning`. The response is immediately `202`; the existing worker runs discovery and scraping in the background.

Website jobs have a 10-minute provider budget and an 11-minute queue expiry. Progress updates keep active jobs from being marked stale. Firecrawl Local keeps crawls in memory, so a worker pod restart ends an active crawl; the job eventually becomes failed and requires resubmission. Shutdown still drains for 150 seconds, and the sidecar stops only after the worker.

### Result endpoints

- `GET /api/scrape`: jobs newest first; `?limit=25&offset=0` supports pagination (limit 1–100). User sessions only list their own jobs.
- `GET /api/scrape/:id/content`: `{ "markdown": "..." }` from the job’s recorded storage location. Returns `404` for unknown jobs, `409` before completion, and `503` when storage cannot be read.

All scrape endpoints accept a user bearer session or the trusted operator API key. Content and history responses disable caching.

## API

### Accounts

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | `{ "email": "you@example.com", "password": "..." }` → account and bearer session |
| POST | `/api/auth/login` | Same credentials → new bearer session |
| GET | `/api/auth/me` | Current account (requires user session) |
| POST | `/api/auth/logout` | Revoke current session |
| POST | `/api/scrape/:id/retry` | Retry a failed, accessible job; returns `202` for a new job, `409` if not failed |

Direct NestJS registration/sign-in responses contain `{ token, user, expiresIn }`. Next.js stores the token in its HttpOnly cookie and returns only the user to browser JavaScript. Authentication attempts are limited to 20 per minute per connecting IP, stored in PostgreSQL so limits work across API replicas. Behind the local Next.js proxy, browser attempts share that proxy’s IP limit.

### `POST /api/scrape`

Creates a scrape job and returns **immediately** — no long-held connection, no ingress-timeout risk.

```bash
curl -X POST http://localhost:3000/api/scrape \
  -H 'authorization: Bearer <API_KEY>' \
  -H 'content-type: application/json' \
  -d '{"url": "https://example.com/article"}'
```

Response `202`:

```json
{
  "id": "abe37f95-9950-4bfc-a477-f227de4b788d",
  "status": "queued",
  "url": "https://example.com/article",
  "statusUrl": "/api/scrape/abe37f95-9950-4bfc-a477-f227de4b788d"
}
```

`400` for an invalid or non-public URL (see SSRF guard below); `401` when authentication is missing, invalid or expired; `502` when the job cannot be enqueued. The job row and queue message commit in one PostgreSQL transaction before `202` is returned. Failures before commit roll back both records.

A response can be lost after a successful commit, so submitting again may create another job; client request deduplication is not implemented.

### `GET /api/scrape/:id`

Poll for progress. `sizeBytes` is the size of the stored Markdown; fetch it from `GET /api/scrape/:id/content`:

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

- Job lifecycle: `queued` → `running` → `completed` | `failed` (errors are persisted on the row). Failed jobs stay failed: automatic queue retries are disabled; use the retry endpoint or submit a new job.
- Processing budgets: Firecrawl 90s, application database queries 5s. Single-page queue expiry is 180s; website jobs use 660s. Interrupted running jobs are failed after 210s by a reaper every 60s when a worker is available. Worker shutdown drains for up to 150s, within a 180s Kubernetes grace period. Settings live in `apps/api/src/jobs/policy.ts`.
- Startup updates existing queue defaults. Messages published before the update retain their original queue options; terminal job guards prevent them from scraping completed or failed jobs again.
- The Markdown, the job's completion and its searchable pages are saved in one Postgres transaction, so a job is never completed without its content.
- `404` for unknown job ids.
- Jobs are processed by the worker entrypoint (`apps/api/src/worker.ts`, pg-boss queue in Postgres). Scale throughput with worker replicas — each processes one job at a time.

### `DELETE /api/scrape/:id`

Deletes a scrape and everything made from it: its Markdown, its searchable pages and any chats about it. For an upload, the stored file is removed from RustFS too, unless a retry of the same upload still uses it. Returns `204`, `404` for an unknown job, and `409` while the scrape is running (delete it once it has finished). In the web app, the **Delete** button is at the bottom of a scrape's page.

### `GET /health` and `GET /health/ready`

Kubernetes probes: `/health` is liveness (process up — deliberately dependency-free, so a DB outage can't cause restart loops). `/health/ready` is readiness — it checks Postgres reachability (2s budget) and returns 503 when the DB is down, which removes the pod from the Service endpoints instead of serving doomed requests.

## Local development

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Edit `apps/api/.env` with your database and API key. For the worker, also supply `FIRECRAWL_API_URL`. The API requires only `DATABASE_URL` and `API_KEY` (`PORT` defaults to 3000); it can run without any worker credentials.

To use dependencies from your existing cluster, run these in separate terminals:

```bash
make forward SERVICE=db           # localhost:5432 -> PostgreSQL
make forward SERVICE=firecrawl    # localhost:3002 -> the worker's Firecrawl Local sidecar
```

Set `DATABASE_URL` to `postgresql://<user>:<password>@localhost:5432/<database>` using your cluster credentials, and `FIRECRAWL_API_URL` to `http://localhost:3002`. Instead of forwarding, you can run Firecrawl Local directly: `cargo install firecrawl-local --version 0.1.0 --locked`, then `FIRECRAWL_CLOUD=off firecrawl-local serve`. On a machine with Chrome installed it also renders JavaScript pages. If localhost:5432 is occupied, use `make forward SERVICE=db LOCAL_PORT=5433` and put port 5433 in the URL. Encode reserved characters in the connection-string username and password.

For frontend-only development against your running cluster, use `make forward SERVICE=api LOCAL_PORT=3001` in one terminal and `make dev` in another. No local database/worker setup is needed.

For full local development, start these in separate terminals:

```bash
make dev-api                   # JSON API on :3001
make dev                       # Next.js on :3000, proxies to :3001
make dev-worker                # background scrape worker
```

Submit a job with `make scrape URL=https://example.com API_KEY=<your-key>`, then poll its returned `statusUrl` with the same bearer key. Startup creates the jobs schema and queue automatically; no separate migration command is needed for this POC.

## Testing

`make test` type-checks Next.js, builds the API and runs focused validation, processor, and timeout tests using Node’s built-in test runner.

## Everyday operations

`make help` groups commands by local development, checks, deployment, and operations. `make logs` and `make forward` default to Next.js; select another service with `SERVICE`. Override the full image name and tag with `make image IMAGE=your-registry/nex-scraper:your-tag`. The most-used targets:

| Command | What it does |
|---|---|
| `make run` | Build, deploy and open Next.js on localhost:3000 |
| `make deploy` | Build and deploy without forwarding |
| `make key` | Show the Kubernetes API key |
| `make status` | kubectl context + all stack resources |
| `make logs SERVICE=worker` (also `web`, `api`, `firecrawl`, `db`) | Tail logs for one service (`firecrawl` is the worker's sidecar) |
| `make restart` | Rolling-restart Next.js + API + worker |
| `make psql` | psql shell inside the Postgres pod |
| `make forward SERVICE=db LOCAL_PORT=5433` | Forward a service; defaults to `web` on port 3000 |
| `make test` | Build and focused regression tests |
| `make image` | Build API/worker and Next.js images (`IMAGE`, `WEB_IMAGE`) |
| `make scrape URL=...` | Submit via the same-origin web proxy on :3000 |

## Upload files

On the dashboard, **Upload files** takes up to 10 documents at a time, 25 MB each: PDF, Word (`.doc`, `.docx`), Excel (`.xls`, `.xlsx`), PowerPoint (`.ppt`, `.pptx`), OpenDocument (`.odt`, `.ods`, `.odp`), RTF, EPUB, text, Markdown and CSV. Each file becomes its own job, converted to Markdown and then handled like a scrape: it appears in the history, can be read, copied, downloaded, retried, searched and asked about.

- `POST /api/uploads` takes the files as `multipart/form-data` (any field name) and returns `202` with `accepted` jobs and `rejected` files with a reason. Each file is checked by its content, not only its name: a renamed file (for example a program called `report.pdf`) is refused.
- Files are stored in RustFS under `uploads/<owner>/<random id>/<file name>`, in the `nex-uploads` bucket (created on first use). A retry converts the stored file again.
- The worker converts text, Markdown and CSV as-is. Documents go through a second Firecrawl Local sidecar on `127.0.0.1:3003`, using short-lived signed RustFS links the worker creates. That instance is started with `--allow-private` so it can reach RustFS; the scraping instance on port 3002 still refuses private addresses, and only the worker can call either.
- Scanned PDFs without a text layer have no text to convert and fail with a clear message.
- RustFS credentials are generated by `deploy.sh` into the `rustfs-credentials` Secret. `make logs SERVICE=storage` shows RustFS logs.

## JavaScript pages (Chrome)

Firecrawl Local runs without Chrome by default. Every page is fetched as plain HTML and converted to Markdown; PDFs and Office documents are parsed too. Server-rendered sites (blogs, docs, news, most marketing sites) work normally. Pages that build their content with JavaScript (single-page apps) come back incomplete: the job still completes and shows the warning *"This page builds its content with JavaScript, so this result is probably incomplete."* A website crawl of such a site may find only a few pages, because links added by JavaScript are not discovered.

Firecrawl Local runs with `FIRECRAWL_CLOUD=off`, so no page or URL is sent to Firecrawl Cloud, and with `FIRECRAWL_LOCAL_BROWSER=auto`, so it uses Chrome only when one is installed and a page needs it.

### Enabling JavaScript rendering

No application code changes are needed:

1. Build the image with Chrome: `FIRECRAWL_WITH_CHROME=true make run` (passes `WITH_CHROME=true` to `apps/firecrawl-local/Dockerfile`, which installs Chromium).
2. In `k8s/worker.yaml`, give the `firecrawl-local` sidecar a memory-backed `/dev/shm` (`emptyDir: { medium: Memory, sizeLimit: 256Mi }`) and raise its memory limit to about 1.5Gi.
3. Chrome's sandbox needs user namespaces, which the default seccomp profile blocks, and Firecrawl Local does not run Chrome without its sandbox. Install a seccomp profile that allows `clone`, `setns` and `unshare` (for example [Playwright's](https://raw.githubusercontent.com/microsoft/playwright/main/utils/docker/seccomp_profile.json)) on the node under `/var/lib/kubelet/seccomp/profiles/`, and set the sidecar's `securityContext.seccompProfile` to `{ type: Localhost, localhostProfile: profiles/<file>.json }`. Do not use `Unconfined`.
4. Check with a JavaScript-heavy site: the warning should disappear. `make logs SERVICE=firecrawl` shows the sandbox error if step 3 is missing.

## Configuration reference

**API entrypoint (`main.ts`)** — injected by `k8s/nestjs.yaml`:

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `3000`) |
| `DATABASE_URL` | Postgres DSN — holds the jobs with their Markdown, the pages and the pg-boss queue; composed from the `postgres-credentials` Secret |
| `API_KEY` | Shared secret for the scrape endpoints (from the `api-auth` Secret) |
| `ANTHROPIC_API_KEY` | Optional; enables Q&A answers by Claude (from the `anthropic-credentials` Secret) |
| `ANTHROPIC_MODEL` | Optional Q&A model override (default `claude-opus-5-5`) |
| `STORAGE_ENDPOINT`, `STORAGE_BUCKET` | RustFS for uploads; `http://rustfs.nex-scraper.svc.cluster.local:9000`, `nex-uploads` |
| `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | RustFS credentials (from the `rustfs-credentials` Secret); without them uploads are off |

**Worker entrypoint (`worker.ts`)** — same image as the API; injected by `k8s/worker.yaml`:

| Variable | Purpose | In-cluster value |
|---|---|---|
| `DATABASE_URL` | Same Postgres DSN as the API | from the `postgres-credentials` Secret |
| `FIRECRAWL_API_URL` | Firecrawl Local base URL | `http://127.0.0.1:3002` (sidecar) |
| `FIRECRAWL_API_KEY` | Optional bearer token, only when Firecrawl Local runs with `--token` | not set |
| `FIRECRAWL_CONVERT_URL` | Firecrawl Local that converts uploaded files | `http://127.0.0.1:3003` (second sidecar) |
| `STORAGE_*` | Same RustFS settings as the API, to read uploaded files | from `worker-config` and the `rustfs-credentials` Secret |

API and worker fail fast at boot when a required variable is missing or malformed.

**Next.js (`apps/web`)** — injected by `k8s/web.yaml`:

| Variable | Purpose |
|---|---|
| `API_URL` | Server-only NestJS URL; default `http://localhost:3001`, Kubernetes `http://nestjs-api:3000` |
| `COOKIE_SECURE` | `false` for local HTTP; set `true` for HTTPS hosting |

## Roadmap

- Scrape metadata + vector embeddings in Postgres/pgvector (the `jobs` table is the anchor); semantic search endpoint
- Add account recovery and email verification when opening beyond a local POC
- A batch (multi-URL) endpoint if needed
- SSRF hardening on the `url` parameter (allowlist / private-network blocking) before internet-facing exposure

### Search collected content

Every page of a user's scrape (one for a single page, up to 25 for a website crawl) is stored in
the PostgreSQL `pages` table with a full-text index, in the same transaction that completes the
job, so it is searchable as soon as the job finishes. No external search service is involved.

- **Search** (`POST /api/search`) ranks the user's pages with Postgres full-text search. Query
  words are stemmed (English) and combined with OR, so a page matching some of them still ranks;
  words in other scripts, such as Bangla, match as written. Results include a short snippet. The
  first 150,000 characters of each page are indexed, which keeps the index under Postgres's
  1 MB limit for text in any script; Ask still reads the whole page.
- **Ask** (`POST /api/ask`) is a chat. Each question sends the full Markdown of the best-matching
  pages (5 by default) to Claude (`claude-opus-5-5` by default, through the Anthropic Messages API)
  as documents with citations enabled. Claude answers only from those pages; answers carry `[n]`
  markers, and each cited source shows the passage Claude quoted.
  - Chats are saved in Postgres (`chats`, `chat_turns`). A question without `chatId` starts a new
    chat, saved with its first answer, and the response includes its `chatId`. Send that `chatId`
    with follow-ups; the server replays the saved turns. `GET /api/chats` lists your chats,
    `GET /api/chats/:id` opens one with its questions, answers and sources, and
    `DELETE /api/chats/:id` removes it. In the web app, chats appear beside the conversation and
    open at `/ask?chat=<id>`.
  - Earlier pages are re-attached in their original order, so `[n]` numbers stay the same for the
    whole chat and prompt caching reuses them. New pages are searched using the last two questions
    as well, so short follow-ups such as "how long does that take?" still find the right pages.
  - One chat holds up to 10 questions and about 300 KB of text (pages plus earlier answers).
  - `jobId` (when starting a chat) limits it to one scrape: all its pages are used (matches first, then crawl order),
    not only keyword matches. In the web app, **Chat with this scrape** on a scrape's page opens
    `/ask?scrape=<job id>`.
- Set `ANTHROPIC_API_KEY` in the `anthropic-credentials` secret (see
  `k8s/secrets.local.yaml.example`), then `make secrets && make restart`. `ANTHROPIC_MODEL`
  overrides the model. Without a key, search still works and the Ask page explains how to enable it.
- If a safety classifier declines a question, the API retries it on a fallback model in the same
  call (`fallbacks: "default"`).
