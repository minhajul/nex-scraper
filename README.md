# nex-scraper

Self-hosted data-scraping platform: a **NestJS API gateway** that drives **Firecrawl** to scrape external sites, stores the raw **Markdown** in **Cloudflare R2**, and is wired for **PostgreSQL + pgvector** (metadata, summaries, semantic search).

## Architecture

```
        frontend / client
               │  POST /api/scrape { "url": "..." }
               ▼
     ┌───────────────────┐   1. scrape request    ┌──────────────────────────┐
     │  NestJS API       │ ─────────────────────▶ │ Firecrawl (self-hosted   │
     │  apps/api  :3000  │ ◀───────────────────── │ Helm release: api,       │
     └─────────┬─────────┘   2. raw markdown      │ workers, redis, rabbitmq,│
               │                                  │ playwright, nuq-postgres)│
               │ 3. upload .md                    └────────────┬─────────────┘
               ▼                                               │
     ┌───────────────────┐                                    ▼
     │  Cloudflare R2    │                            external websites
     │  (S3-compatible)  │
     ├───────────────────┤
     │  PostgreSQL 16    │
     │  + pgvector       │  metadata / embeddings (wired — upcoming)
     └───────────────────┘
```

| Component | Role | In-cluster DNS |
|---|---|---|
| NestJS API (`apps/api`) | API gateway — triggers scrapes, stores markdown, serves data | `nestjs-api.nex-scraper.svc.cluster.local:3000` |
| Firecrawl | Scrapes / crawls / interacts with external sites (official Helm chart) | `firecrawl-api.nex-scraper.svc.cluster.local:3002` |
| Cloudflare R2 | Managed S3-compatible storage for raw `.md` files | external (S3 API) |
| PostgreSQL 16 + pgvector | Metadata, summarized content, vector embeddings | `postgres.nex-scraper.svc.cluster.local:5432` |

Everything runs in the `nex-scraper` namespace. R2 is fully managed by Cloudflare, so only its credentials live in the cluster.

## Repository layout

```
├── apps/api/           NestJS API gateway — self-contained package (own package.json, Dockerfile)
├── k8s/                Kubernetes manifests
│   ├── postgres.yaml         pgvector Postgres: Deployment + Service + PVC + credentials Secret
│   ├── r2-secret.yaml        Cloudflare R2 credentials Secret
│   ├── nestjs.yaml           API Deployment + Service + ConfigMap
│   └── firecrawl-values.yaml Helm values overrides for the official Firecrawl chart
├── deploy.sh           One-shot bootstrap of the whole stack
├── Makefile            Everyday operator commands (make help)
└── .firecrawl-chart/   Local clone of the Firecrawl chart repo (created by deploy.sh, gitignored)
```

## Prerequisites

- Node.js ≥ 20 (22 recommended) and Docker
- `kubectl`, `helm`, `git`
- A Kubernetes cluster with a default StorageClass — k3s, kind, minikube and OrbStack all work
- A Cloudflare R2 bucket + API token for real object storage

## Quick start

**1. Configure credentials** — the manifests ship with base64-encoded placeholders. Replace them (encode with `echo -n '<value>' | base64`):

- `k8s/postgres.yaml` → `POSTGRES_PASSWORD`
- `k8s/r2-secret.yaml` → `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`

**2. Point `k8s/nestjs.yaml` at your built API image** (placeholder: `ghcr.io/your-org/nex-scraper-api:latest`):

```bash
make image                      # builds nex-scraper-api:0.1.0 from apps/api
# then push it to your registry — or for local clusters:
#   kind load docker-image nex-scraper-api:0.1.0
#   minikube image load nex-scraper-api:0.1.0
```

**3. Deploy the stack** (idempotent — safe to re-run):

```bash
make deploy
```

`deploy.sh` ensures the namespace exists, applies Postgres + the R2 secret, waits for Postgres, installs the Firecrawl Helm release (`--wait`), deploys the API, and prints a summary.

**4. Try it:**

```bash
make status                     # context + pods/services/PVCs/secrets
make port-forward-api           # localhost:3000 -> nestjs-api:3000
make scrape URL=https://example.com
```

## API

### `POST /api/scrape`

Scrapes a page via Firecrawl and stores the raw markdown in R2.

```bash
curl -X POST http://localhost:3000/api/scrape \
  -H 'content-type: application/json' \
  -d '{"url": "https://example.com/article"}'
```

Response `201`:

```json
{
  "success": true,
  "url": "https://example.com/article",
  "title": "Example Article",
  "bucket": "nex-scraper-raw",
  "key": "scrapes/2026-09-13/example.com-15d3319f-065859.md",
  "sizeBytes": 107,
  "scrapedAt": "2026-09-13T06:58:59.789Z"
}
```

- Object key layout: `scrapes/<yyyy-mm-dd>/<hostname>-<sha1(url)[:8]>-<hhmmss>.md` — date-sorted, human-readable, collision-safe.
- `400` for an invalid URL; `502` when Firecrawl or the storage upload fails (reason included).
- The request is **synchronous** — it blocks until Firecrawl finishes (up to ~90s). Fine for single pages; bulk crawls will move to a queue (see roadmap).

### `GET /health`

Liveness/readiness endpoint used by the k8s probes → `{"status":"ok"}`.

## Local development

```bash
make install                                    # npm install in apps/api
cp apps/api/.env.example apps/api/.env          # then fill in real values
make dev                                        # watch mode on :3000
```

Tip: keep `FIRECRAWL_API_URL=http://localhost:3002` in `.env` (the `.env.example` default) and run `make port-forward-firecrawl` in another terminal — your local app then talks to the in-cluster Firecrawl.

## Everyday operations

`make help` lists everything. The most-used targets:

| Command | What it does |
|---|---|
| `make deploy` | Deploy / update the whole stack |
| `make status` | kubectl context + all stack resources |
| `make logs` / `make logs-firecrawl` | Tail API / Firecrawl logs |
| `make restart` | Rolling-restart the API |
| `make upgrade-firecrawl` | Re-apply Firecrawl Helm values |
| `make psql` | psql shell inside the Postgres pod |
| `make port-forward-api` / `make port-forward-firecrawl` | Local access to in-cluster services |
| `make image` / `make scrape URL=...` | Build the app image / smoke-test the endpoint |

## Configuration reference (`apps/api`)

| Variable | Purpose | In-cluster value |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `FIRECRAWL_API_URL` | Firecrawl base URL | `http://firecrawl-api.nex-scraper.svc.cluster.local:3002` |
| `FIRECRAWL_API_KEY` | Bearer key (any value when self-hosted, `USE_DB_AUTHENTICATION=false`) | `fc-nex-local` |
| `S3_ENDPOINT` | R2 S3 endpoint | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | R2 credentials | from `r2-credentials` Secret |
| `S3_BUCKET_NAME` | Bucket for raw markdown | `nex-scraper-raw` |
| `DATABASE_URL` | Postgres DSN — wired via the `postgres-credentials` Secret, used by upcoming metadata/embedding work | `postgresql://…@postgres.nex-scraper.svc.cluster.local:5432/nex_scraper` |

The app fail-fasts at boot if any required variable is missing or malformed. All variables are injected by `k8s/nestjs.yaml` (ConfigMap `nestjs-config` + Secrets) — no local config files needed in-cluster.

## Tear down

```bash
helm uninstall firecrawl -n nex-scraper
kubectl delete namespace nex-scraper
```

⚠️ Deleting the namespace also deletes the `postgres-data` PVC — all stored data is lost.

## Roadmap

- Persist scrape metadata + vector embeddings in Postgres/pgvector; semantic search endpoint (`DATABASE_URL` is already wired)
- Async/batch scraping through a job queue instead of blocking HTTP requests
- SSRF hardening on the `url` parameter (allowlist / private-network blocking) before internet-facing exposure
