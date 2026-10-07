# nex-scraper

Self-hosted data-scraping platform: a **NestJS API gateway** that accepts scrape requests and queues them, a **worker** that drives **Firecrawl** and stores the raw **Markdown** in **S3-compatible storage**, backed by **PostgreSQL** for job state and queue delivery.

## Architecture

```
        frontend / client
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
| NestJS API (`apps/api`) | Accepts scrape requests, persists jobs, returns `202`, serves job status | `nestjs-api.nex-scraper.svc.cluster.local:3000` |
| Scraper worker (entrypoint of `apps/api`) | Consumes the queue: Firecrawl scrape → R2 upload → job update | `deployment/scraper-worker` (no HTTP) |
| Firecrawl | Scrapes / crawls / interacts with external sites (official Helm chart) | `firecrawl-api.nex-scraper.svc.cluster.local:3002` |
| Local S3 ([SeaweedFS](https://github.com/seaweedfs/seaweedfs#quick-start)) | Persistent raw `.md` files; bucket created automatically | `local-s3:8333` |
| PostgreSQL 16 | `jobs` table + pg-boss queue | `postgres.nex-scraper.svc.cluster.local:5432` |

The existing Kubernetes manifests retain the pgvector-capable PostgreSQL image, but the application does not enable or require the vector extension. Schema startup uses an advisory lock; versioned migrations can be added when schema alterations are needed.

Everything runs in the `nex-scraper` namespace. The default POC setup uses local S3 storage with a persistent volume. Existing R2 credentials are also supported and are reused.

## Repository layout

```
├── apps/api/           The platform in one package: API gateway entrypoint (main.ts)
│                       + scraper worker entrypoint (worker.ts), one shared image
│                       src/jobs/runtime.ts owns shared database/queue setup and cleanup
├── k8s/                Kubernetes manifests
│   ├── postgres.yaml         pgvector Postgres: Deployment + Service + PVC + credentials Secret
│   ├── local-s3.yaml         Persistent local S3 storage
│   ├── r2-secret.yaml        Optional Cloudflare R2 credentials template
│   ├── nestjs.yaml           API Deployment + Service + ConfigMap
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

Requires Docker, `kubectl`, Helm, Git and OpenSSL. The `make scrape` helper and local builds also use Node.js 20 or newer. The setup supports OrbStack (your current cluster), kind and minikube, with a default StorageClass. For kind, the `kind` CLI is also needed; for minikube, its CLI is needed. The selected Kubernetes context is printed before setup.

This command builds the application image, makes it available to the cluster, generates missing credentials, deploys PostgreSQL, local S3 and Firecrawl, starts the API and worker, and forwards the API to **http://localhost:3000**. No Cloudflare account, `.env` file, manual image edits, or separate API-key generation is needed. The first startup downloads images and can take several minutes. Firecrawl uses one worker per queue; the extraction worker is disabled, while one small prefetch worker supports website crawling.

In another terminal:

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

This installs locked dependencies when needed and compiles the API and worker. `make start` also builds first; local execution needs the environment described below.

## Web interface

With `make run` running, open **http://localhost:3000**. Run `make key`, paste the key into the page, and select **Connect**.

Submit a public URL to watch its status update automatically. Choose **Single page** for one URL, or **Website · up to 25 pages** to follow discoverable links across the same hostname. Select a job from the latest 25 scrapes to see its title, timestamps, attempts, errors, size and storage location. Completed jobs show the stored Markdown with Copy and Download controls. Website results combine the saved pages with their source URLs; details show page progress and warnings for partial results. Markdown is displayed as plain text. The key is kept in page memory; reconnect after reloading.

The page is served by the API from the same image and port. There is no separate frontend server or build. History and content use the existing API-key authentication. For local API development, configure `S3_ENDPOINT`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` to read stored content; Kubernetes injects these automatically.

Website mode uses the [Firecrawl crawl API](https://docs.firecrawl.dev/api-reference/v1-endpoint/crawl-post) and is bounded to 25 pages, excludes external links and subdomains, ignores query-string variants, and uses one Firecrawl crawl request at a time. It does not guarantee every page is discoverable or accessible: login-only, robots-blocked, unlinked and failed pages may be omitted. A crawl with no readable pages fails.

To submit website mode through the API, send `{ "url": "https://example.com/", "mode": "crawl" }` to `POST /api/scrape`. Omitting `mode` keeps single-page behavior. Status includes `kind`, `pageCount`, `pageTotal` and `warning`. The response is immediately `202`; the existing worker runs discovery and scraping in the background.

Website jobs have a 10-minute provider budget and an 11-minute queue expiry. Progress updates keep active jobs from being marked stale. Restarts can interrupt an active crawl; it eventually becomes failed and requires resubmission. Shutdown still drains for 150 seconds. Cancellation of Firecrawl is attempted on handled failures; an abrupt worker termination can leave the upstream crawl running.

### Result endpoints

- `GET /api/scrape`: the latest 25 jobs, newest first.
- `GET /api/scrape/:id/content`: `{ "markdown": "..." }` from the job’s recorded storage location. Returns `404` for unknown jobs, `409` before completion, and `503` when storage cannot be read.

Both endpoints require the same bearer key as submission and status. Content and history responses disable caching.

## API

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

`400` for an invalid or non-public URL (see SSRF guard below); `401` when the API key is missing or wrong; `502` when the job cannot be enqueued. The job row and queue message commit in one PostgreSQL transaction before `202` is returned. Failures before commit roll back both records.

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

- Job lifecycle: `queued` → `running` → `completed` | `failed` (errors are persisted on the row). Failed jobs stay failed: automatic queue and upload retries are disabled; submit a new job to retry.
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
```

Edit `apps/api/.env` with your database and API key. For the worker, also supply Firecrawl and S3 settings. The API requires only `DATABASE_URL` and `API_KEY` (`PORT` defaults to 3000); it can run without any worker credentials.

To use dependencies from your existing cluster, run these in separate terminals:

```bash
make forward SERVICE=db           # localhost:5432 -> PostgreSQL
make forward SERVICE=firecrawl    # localhost:3002 -> Firecrawl
```

Set `DATABASE_URL` to `postgresql://<user>:<password>@localhost:5432/<database>` using your cluster credentials, and `FIRECRAWL_API_URL` to `http://localhost:3002`. If localhost:5432 is occupied, use `make forward SERVICE=db LOCAL_PORT=5433` and put port 5433 in the URL. Encode reserved characters in the connection-string username and password.

Start the application in two more terminals:

```bash
make dev                       # API on :3000
make dev-worker                # background scrape worker
```

Submit a job with `make scrape URL=https://example.com API_KEY=<your-key>`, then poll its returned `statusUrl` with the same bearer key. Startup creates the jobs schema and queue automatically; no separate migration command is needed for this POC.

## Testing

`make test` builds the package and runs focused validation, processor, and timeout tests using Node’s built-in test runner.

`make e2e` runs the async flow end-to-end in isolation: it builds the package, boots a throwaway Postgres container (Docker, standard PostgreSQL 16 by default), a mock Firecrawl and a fake S3, then asserts the whole lifecycle — enqueue → 202 → poll to completion → storage read-back, validation errors, the storage-outage failure path (job row ends `failed` with the error persisted), and atomic submission (commit visibility, publication rollback, null queue results, and abrupt transaction connection loss). It also checks startup-failure cleanup and repeated shutdown. Fake S3 uses the pinned development dependency installed by `make install`, with no per-run npm download. No cluster or real credentials are needed; everything is cleaned up on exit. Docker may download the PostgreSQL image on its first run.

## Everyday operations

`make help` groups commands by local development, checks, deployment, and operations. `make logs` and `make forward` default to the API; select another service with `SERVICE`. Override the full image name and tag with `make image IMAGE=your-registry/nex-scraper:your-tag`. The most-used targets:

| Command | What it does |
|---|---|
| `make run` | Build, deploy and forward the API to localhost |
| `make deploy` | Build and deploy without forwarding |
| `make key` | Show the Kubernetes API key |
| `make status` | kubectl context + all stack resources |
| `make logs SERVICE=worker` (also `api`, `firecrawl`, `db`) | Tail logs for one service |
| `make restart` | Rolling-restart the API + worker |
| `make upgrade-firecrawl` | Re-apply Firecrawl Helm values |
| `make psql` | psql shell inside the Postgres pod |
| `make forward SERVICE=db LOCAL_PORT=5433` | Forward a service; defaults to `api` and its normal port |
| `make test` | Build and focused regression tests |
| `make image` | Build the platform image (API + worker entrypoints) |
| `make e2e` | End-to-end suite against throwaway mocks (needs Docker) |
| `make scrape URL=...` | Smoke-test the endpoint (API on :3000) |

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

Both apps fail fast at boot when a required variable is missing or malformed.

## Security

- **API key authentication** — the scrape endpoints require `Authorization: Bearer <API_KEY>` (or `X-API-Key`), compared timing-safely against the `api-auth` Secret. Health endpoints stay unauthenticated for k8s probes.
- **SSRF guard** — scrape URLs are validated beyond syntax: loopback/private/link-local/reserved IP literals (IPv4 + IPv6) and internal hostnames (`.local`, `.internal`, `.home.arpa`, `localhost`) are rejected, and the hostname is DNS-resolved at enqueue time so every resolved address must be public. DNS rebinding and redirects remain limitations: before exposing scraping to untrusted users, enforce private-network blocking at the fetch/egress boundary.
- **Dependencies** — installation uses the committed lockfile. Fake S3 is a development dependency and is pruned from the runtime image; Fastify serves the JSON API without upload middleware.
- **Containers** — both entrypoints run as the non-root `node` user from a minimal alpine image; no secrets are baked into images (`.env` is dockerignored).
- Remaining gaps, accepted for this stage: no rate limiting on the API, no NetworkPolicies, and no public ingress. Generated credentials are reused; rotate them deliberately when needed.

## POC boundaries

Failed jobs require resubmission. Interrupted running jobs become failed when a worker's reaper runs; they are not resumed. An R2 upload can succeed before a database update fails, leaving an orphaned object. Lost responses after commit can lead to duplicate submissions. This POC has no request deduplication, object cleanup, or automatic retry orchestration.

## Tear down

```bash
helm uninstall firecrawl -n nex-scraper
kubectl delete namespace nex-scraper
```

⚠️ Deleting the namespace also deletes the database and local S3 PVCs — job history and stored Markdown are lost.

## Roadmap

See the [phase-by-phase simplification plan](docs/simplification-plan.md) for the POC-focused reliability fixes, small cleanup steps, and acceptance criteria.

- Scrape metadata + vector embeddings in Postgres/pgvector (the `jobs` table is the anchor); semantic search endpoint
- Job retries with backoff / dead-letter queue, and a batch (multi-URL) endpoint
- SSRF hardening on the `url` parameter (allowlist / private-network blocking) before internet-facing exposure
