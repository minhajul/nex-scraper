# nex-scraper

Self-hosted data-scraping platform with a **Next.js frontend** for email/password accounts, URL submission and private scrape history: a **NestJS API gateway** that accepts scrape requests and queues them, a **worker** that drives **Firecrawl** and stores the raw **Markdown** in **S3-compatible storage**, backed by **PostgreSQL** for job state and queue delivery.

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
     ┌───────────────────┐  scrape    ┌──────────────────────────┐
     │  scraper-worker   │ ─────────▶ │ Firecrawl (self-hosted   │
     │  apps/api:worker  │            │ Helm release: api,       │
     └─────────┬─────────┘            │ workers, redis, rabbitmq,│
               │  upload .md          │ playwright, nuq-postgres)│
               ▼                      └────────────┬─────────────┘
     ┌───────────────────┐                         │
     │  Local S3 / R2    │                  external websites
     │  (S3-compatible)  │
     └───────────────────┘
```

| Component | Role | In-cluster DNS |
|---|---|---|
| Next.js (`apps/web`) | Landing, authentication, dashboard, history and content pages; same-origin API proxy | `nex-web:3000` |
| NestJS API (`apps/api`) | JSON endpoints, accounts, sessions, job ownership and queue publication | `nestjs-api.nex-scraper.svc.cluster.local:3000` |
| Scraper worker (entrypoint of `apps/api`) | Consumes the queue: Firecrawl scrape → R2 upload → job update | `deployment/scraper-worker` (no HTTP) |
| Firecrawl | Scrapes / crawls / interacts with external sites (official Helm chart) | `firecrawl-api.nex-scraper.svc.cluster.local:3002` |
| Local S3 ([SeaweedFS](https://github.com/seaweedfs/seaweedfs#quick-start)) | Persistent raw `.md` files; bucket created automatically | `local-s3:8333` |
| PostgreSQL 16 | Accounts, sessions, `jobs` table + pg-boss queue | `postgres.nex-scraper.svc.cluster.local:5432` |

The existing Kubernetes manifests retain the pgvector-capable PostgreSQL image, but the application does not enable or require the vector extension. Schema startup uses an advisory lock; versioned migrations can be added when changes require data backfills or rollbacks.

Everything runs in the `nex-scraper` namespace. The default POC setup uses local S3 storage with a persistent volume. Existing R2 credentials are also supported and are reused.

## Repository layout

```
├── apps/web/           Next.js App Router frontend, its own image
├── apps/api/           JSON APIs: API gateway entrypoint (main.ts)
│                       + scraper worker entrypoint (worker.ts), one shared image
│                       src/jobs/runtime.ts owns shared database/queue setup and cleanup
├── k8s/                Kubernetes manifests
│   ├── postgres.yaml         pgvector Postgres: Deployment + Service + PVC + credentials Secret
│   ├── local-s3.yaml         Persistent local S3 storage
│   ├── r2-secret.yaml        Optional Cloudflare R2 credentials template
│   ├── nestjs.yaml           API Deployment + Service + ConfigMap
│   ├── web.yaml              Next.js Deployment + Service
│   ├── worker.yaml           Worker Deployment + ConfigMap
│   └── firecrawl-values.yaml Helm values overrides for the official Firecrawl chart
├── deploy.sh           One-shot bootstrap of the whole stack
├── Makefile            Everyday operator commands (make help)
├── docs/               POC simplification plan and verification record
└── .firecrawl-chart/   Local clone of the Firecrawl chart repo (created by deploy.sh, gitignored)
```

## Quick start

Start Docker and your local Kubernetes cluster, then run:

```bash
make run
```

Requires Docker, `kubectl`, Helm, Git and OpenSSL. The `make scrape` helper and local builds also use Node.js 22 or newer. The setup supports OrbStack (your current cluster), kind and minikube, with a default StorageClass. For kind, the `kind` CLI is also needed; for minikube, its CLI is needed. The selected Kubernetes context is printed before setup.

This command builds both application images, makes them available to the cluster, generates missing credentials, deploys PostgreSQL, local S3 and Firecrawl, starts Next.js, the API and worker, and forwards the web app to **http://localhost:3000**. No Cloudflare account, `.env` file, manual image edits, or separate API-key generation is needed. The first startup downloads images and can take several minutes. Firecrawl uses one worker per queue; the extraction worker is disabled, while one small prefetch worker supports website crawling.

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
- `/dashboard`: submit a single page or a same-website crawl of up to 25 pages.
- `/scrapes`: private history, paginated in groups of 25.
- `/scrapes/:id`: live progress, metadata, errors and stored Markdown with Copy and Download.
- Failed scrapes have a **Retry scrape** button. Retry creates a new job; the failed attempt stays in history.

The browser stays signed in with a seven-day HttpOnly, SameSite=Lax session cookie. Sign-out revokes the server session. Passwords use salted scrypt hashes; session tokens are stored as SHA-256 hashes in PostgreSQL. Cookie-based mutations require a matching request origin.

`apps/api` serves JSON only. Next.js forwards same-origin `/api/*` requests to NestJS; API keys and database/storage credentials are never injected into frontend bundles. Each email account only sees its own jobs, including content and retries. Existing jobs and API-key submissions remain accessible through the trusted operator API key, which can access all jobs. No old jobs are assigned to new accounts.

This POC supports registration and sign-in, without email verification, password reset, social login, or team management. Keep it on your local cluster. For HTTPS hosting, set `COOKIE_SECURE=true` on Next.js; local HTTP uses `false`.

Website mode uses the [Firecrawl crawl API](https://docs.firecrawl.dev/api-reference/v1-endpoint/crawl-post) and is bounded to 25 pages, excludes external links and subdomains, ignores query-string variants, and uses one Firecrawl crawl request at a time. It does not guarantee every page is discoverable or accessible: login-only, robots-blocked, unlinked and failed pages may be omitted. A crawl with no readable pages fails.

To submit website mode through the API, send `{ "url": "https://example.com/", "mode": "crawl" }` to `POST /api/scrape`. Omitting `mode` keeps single-page behavior. Status includes `kind`, `pageCount`, `pageTotal` and `warning`. The response is immediately `202`; the existing worker runs discovery and scraping in the background.

Website jobs have a 10-minute provider budget and an 11-minute queue expiry. Progress updates keep active jobs from being marked stale. Restarts can interrupt an active crawl; it eventually becomes failed and requires resubmission. Shutdown still drains for 150 seconds. Cancellation of Firecrawl is attempted on handled failures; an abrupt worker termination can leave the upstream crawl running.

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

Poll for progress and the stored object key. The `r2Bucket` and `r2Key` fields identify the object in either local S3 or R2:

```json
{
  "id": "abe37f95-9950-4bfc-a477-f227de4b788d",
  "url": "https://example.com/article",
  "status": "completed",
  "title": "Example Article",
  "r2Bucket": "nex-scraper-raw",
  "r2Key": "scrapes/abe37f95-9950-4bfc-a477-f227de4b788d.md",
  "sizeBytes": 107,
  "error": null,
  "attempts": 1,
  "createdAt": "2026-09-13T06:58:07.491Z",
  "updatedAt": "2026-09-13T06:58:08.839Z",
  "finishedAt": "2026-09-13T06:58:08.839Z"
}
```

- Job lifecycle: `queued` → `running` → `completed` | `failed` (errors are persisted on the row). Failed jobs stay failed: automatic queue and upload retries are disabled; use the retry endpoint or submit a new job.
- Processing budgets: Firecrawl 90s (including a three-second rendering wait for JavaScript pages), R2 upload 30s, application database queries 5s. Single-page queue expiry is 180s; website jobs use 660s. Interrupted running jobs are failed after 210s by a reaper every 60s when a worker is available. Worker shutdown drains for up to 150s, within a 180s Kubernetes grace period. Settings live in `apps/api/src/jobs/policy.ts`.
- Startup updates existing queue defaults. Messages published before the update retain their original queue options; terminal job guards prevent them from scraping completed or failed jobs again.
- Object key layout: `scrapes/<jobId>.md` for new jobs; existing job keys remain unchanged.
- `404` for unknown job ids.
- Jobs are processed by the worker entrypoint (`apps/api/src/worker.ts`, pg-boss queue in Postgres). Scale throughput with worker replicas — each processes one job at a time.

### `GET /health` and `GET /health/ready`

Kubernetes probes: `/health` is liveness (process up — deliberately dependency-free, so a DB outage can't cause restart loops). `/health/ready` is readiness — it checks Postgres reachability (2s budget) and returns 503 when the DB is down, which removes the pod from the Service endpoints instead of serving doomed requests.

## Local development

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Edit `apps/api/.env` with your database and API key. For the worker, also supply Firecrawl and S3 settings. The API requires only `DATABASE_URL` and `API_KEY` (`PORT` defaults to 3000); it can run without any worker credentials.

To use dependencies from your existing cluster, run these in separate terminals:

```bash
make forward SERVICE=db           # localhost:5432 -> PostgreSQL
make forward SERVICE=firecrawl    # localhost:3002 -> Firecrawl
```

Set `DATABASE_URL` to `postgresql://<user>:<password>@localhost:5432/<database>` using your cluster credentials, and `FIRECRAWL_API_URL` to `http://localhost:3002`. If localhost:5432 is occupied, use `make forward SERVICE=db LOCAL_PORT=5433` and put port 5433 in the URL. Encode reserved characters in the connection-string username and password.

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

`make e2e` runs the async flow end-to-end in isolation: it builds both apps, starts Next.js, boots a throwaway Postgres container (Docker, standard PostgreSQL 16 by default), a mock Firecrawl and a fake S3, then asserts the whole lifecycle — enqueue → 202 → poll to completion → storage read-back, validation errors, the storage-outage failure path (job row ends `failed` with the error persisted), and atomic submission (commit visibility, publication rollback, null queue results, and abrupt transaction connection loss). It also checks account registration/sign-in, user isolation for status/content/retry, pagination, session expiration/revocation, HttpOnly cookies, CSRF rejection, authentication rate limits, startup-failure cleanup and repeated shutdown. Fake S3 uses the pinned development dependency installed by `make install`, with no per-run npm download. No cluster or real credentials are needed; everything is cleaned up on exit. Docker may download the PostgreSQL image on its first run.

## Everyday operations

`make help` groups commands by local development, checks, deployment, and operations. `make logs` and `make forward` default to Next.js; select another service with `SERVICE`. Override the full image name and tag with `make image IMAGE=your-registry/nex-scraper:your-tag`. The most-used targets:

| Command | What it does |
|---|---|
| `make run` | Build, deploy and open Next.js on localhost:3000 |
| `make deploy` | Build and deploy without forwarding |
| `make key` | Show the Kubernetes API key |
| `make status` | kubectl context + all stack resources |
| `make logs SERVICE=worker` (also `web`, `api`, `firecrawl`, `db`) | Tail logs for one service |
| `make restart` | Rolling-restart Next.js + API + worker |
| `make upgrade-firecrawl` | Re-apply Firecrawl Helm values |
| `make psql` | psql shell inside the Postgres pod |
| `make forward SERVICE=db LOCAL_PORT=5433` | Forward a service; defaults to `web` on port 3000 |
| `make test` | Build and focused regression tests |
| `make image` | Build API/worker and Next.js images (`IMAGE`, `WEB_IMAGE`) |
| `make e2e` | End-to-end suite against throwaway mocks (needs Docker) |
| `make scrape URL=...` | Submit via the same-origin web proxy on :3000 |

## Configuration reference

**API entrypoint (`main.ts`)** — injected by `k8s/nestjs.yaml`:

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `3000`) |
| `DATABASE_URL` | Postgres DSN — holds the `jobs` table and the pg-boss queue; composed from the `postgres-credentials` Secret |
| `API_KEY` | Shared secret for the scrape endpoints (from the `api-auth` Secret) |

**Worker entrypoint (`worker.ts`)** — same image as the API; injected by `k8s/worker.yaml`:

| Variable | Purpose | In-cluster value |
|---|---|---|
| `DATABASE_URL` | Same Postgres DSN as the API | from the `postgres-credentials` Secret |
| `FIRECRAWL_API_URL` | Firecrawl base URL | `http://firecrawl-api.nex-scraper.svc.cluster.local:3002` |
| `FIRECRAWL_API_KEY` | Bearer key (any value when self-hosted) | `fc-nex-local` |
| `S3_ENDPOINT` | S3-compatible endpoint | `http://local-s3:8333` by default |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | R2 credentials | from the `r2-credentials` Secret |
| `S3_BUCKET_NAME` | Bucket for raw markdown | `nex-scraper-raw` |

API and worker fail fast at boot when a required variable is missing or malformed.

**Next.js (`apps/web`)** — injected by `k8s/web.yaml`:

| Variable | Purpose |
|---|---|
| `API_URL` | Server-only NestJS URL; default `http://localhost:3001`, Kubernetes `http://nestjs-api:3000` |
| `COOKIE_SECURE` | `false` for local HTTP; set `true` for HTTPS hosting |

## Security

- **User authentication** — revocable bearer sessions scope every job read, content read, listing and retry to the account. Authentication attempts are rate-limited. Scraped Markdown is displayed as text, never executed as HTML.
- **Operator API key** — trusted API clients can use `Authorization: Bearer <API_KEY>` (or `X-API-Key`), compared timing-safely against the `api-auth` Secret. Health endpoints stay unauthenticated for k8s probes.
- **SSRF guard** — scrape URLs are validated beyond syntax: loopback/private/link-local/reserved IP literals (IPv4 + IPv6) and internal hostnames (`.local`, `.internal`, `.home.arpa`, `localhost`) are rejected, and the hostname is DNS-resolved at enqueue time so every resolved address must be public. DNS rebinding and redirects remain limitations: before exposing scraping to untrusted users, enforce private-network blocking at the fetch/egress boundary.
- **Dependencies** — installation uses the committed lockfile. Fake S3 is a development dependency and is pruned from the runtime image; Fastify serves the JSON API without upload middleware.
- **Containers** — Next.js, API and worker run as the non-root `node` user from a minimal alpine image; no secrets are baked into images (`.env` is dockerignored).
- Remaining gaps, accepted for this stage: no scrape quotas or per-user submission rate limiting, no NetworkPolicies, and no public ingress. Generated credentials are reused; rotate them deliberately when needed.

## POC boundaries

Failed jobs can be retried manually; retries preserve the original failure. Interrupted running jobs become failed when a worker's reaper runs; they are not resumed. An R2 upload can succeed before a database update fails, leaving an orphaned object. Lost responses after commit can lead to duplicate submissions. This POC has no request deduplication, object cleanup, or automatic retry orchestration.

## Tear down

```bash
helm uninstall firecrawl -n nex-scraper
kubectl delete namespace nex-scraper
```

⚠️ Deleting the namespace also deletes the database and local S3 PVCs — job history and stored Markdown are lost.

## Roadmap

See the [phase-by-phase simplification plan](docs/simplification-plan.md) for the POC-focused reliability fixes, small cleanup steps, and acceptance criteria.

- Scrape metadata + vector embeddings in Postgres/pgvector (the `jobs` table is the anchor); semantic search endpoint
- Add account recovery and email verification when opening beyond a local POC
- A batch (multi-URL) endpoint if needed
- SSRF hardening on the `url` parameter (allowlist / private-network blocking) before internet-facing exposure

### Search collected content

The dashboard includes private search through Cloudflare AI Search. New owned
scrapes save individual page documents for indexing. Normal scraping works with
local storage; managed search requires real R2 and an AI Search instance.
See [managed search setup](docs/managed-search.md) for the one-time configuration.
