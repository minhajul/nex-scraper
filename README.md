# NexScraper

Self-hosted scraping platform. Submit a URL, crawl a site (up to 25 pages) or upload documents; get clean **Markdown** you can search and chat with.

- **Next.js** web app (`apps/web`): accounts, dashboard, private history, search and Ask.
- **NestJS API** (`apps/api`): saves each job as a queued row in Postgres.
- **Worker** (same image): drives **[Firecrawl Local](https://docs.firecrawl.dev/quickstarts/firecrawl-local)** sidecars and saves Markdown and searchable pages to **PostgreSQL**.
- **[RustFS](https://rustfs.com)**: S3-compatible storage for uploads.

Everything runs in the `nex-scraper` namespace on your local Kubernetes cluster. No cloud accounts are needed; an Anthropic API key is optional, for Ask.

## Architecture

```
  Browser ──▶ Next.js :3000 ──/api/*──▶ NestJS API ──enqueue──▶ Postgres (jobs, pages)
                                                                        │ claim
                                         ┌──────────────────────────────▼──────────────┐
                                         │ scraper-worker pod                          │
                                         │  worker ──▶ firecrawl-local :3002 (scrape) ─┼──▶ websites
                                         │         └─▶ firecrawl-local :3003 (convert) ┼──▶ RustFS
                                         └─────────────────────────────────────────────┘
```

`POST /api/scrape` returns `202` at once; the worker scrapes in the background and saves the Markdown, the job's completion and its full-text-indexed pages in one transaction.

## Quick start

Requires Docker, `kubectl`, OpenSSL, Node.js 22+ and Kubernetes 1.29+ with a default StorageClass (OrbStack, kind or minikube).

```bash
cp k8s/secrets.local.yaml.example k8s/secrets.local.yaml   # optional: add your Anthropic key for Ask
make run
```

This builds the images, generates credentials, deploys everything and forwards **http://localhost:3000**, where you create an account. The first run compiles Firecrawl Local and takes several minutes.

- Ctrl+C stops forwarding only; the app and its data keep running.
- `make run` again rebuilds and restarts only the apps whose code changed; `make forward` reconnects without rebuilding.

From the command line, as your account (it asks for the password):

```bash
make scrape URL=https://example.com EMAIL=you@example.com
```

## Features

- **Scrape** one page, or **crawl** a website (same site, up to 25 pages).
- **Upload** up to 10 documents at a time, 25 MB each: PDF, Office, OpenDocument, RTF, EPUB, text, Markdown, CSV.
- **History** at `/scrapes`, with live progress, Copy, Download, Retry and Delete.
- **Search** across everything you've collected (Postgres full-text).
- **Ask** Claude about your pages, with cited sources and saved chats, or chat with a single scrape.

Each account only sees its own jobs. This is a local proof of concept: no email verification or password reset, and JavaScript-heavy pages need [Chrome enabled](docs/operations.md#javascript-pages-chrome).

## Commands

`make help` lists everything. The most-used:

| Command | What it does |
|---|---|
| `make run` | Build, deploy and open localhost:3000 |
| `make deploy` | Build and deploy without forwarding |
| `make status` | Current kubectl context and stack resources |
| `make logs SERVICE=worker` | Tail logs (`web`, `api`, `worker`, `firecrawl`, `convert`, `db`, `storage`) |
| `make restart` | Rolling-restart web, API and worker |
| `make forward SERVICE=db LOCAL_PORT=5433` | Forward a service (default `web` on 3000) |
| `make psql` | psql inside the Postgres pod |
| `make backup` | Dump the database and uploads to `backups/` |
| `make restore FILE=backups/nex-<stamp>.dump` | Restore a backup (asks first; add `RUSTFS_FILE=...` for uploads) |
| `make destroy` | Delete the namespace and all data (asks first) |
| `make check` | Everything CI runs: lint, tests, type check and the web build |
| `make test` | API tests and the web type check |
| `make e2e` | Browser smoke test (Playwright) against the running app on :3000 |
| `make lint` / `make format` | Check / fix formatting and lint with Biome |

## Local development

```bash
cp apps/api/.env.example apps/api/.env          # set DATABASE_URL, FIRECRAWL_API_URL
cp apps/web/.env.example apps/web/.env.local

make dev-api      # API on :3001
make dev          # Next.js on :3000, rewriting /api to :3001
make dev-worker   # scrape worker
```

You can use your cluster's database and Firecrawl via `make forward SERVICE=db` and `make forward SERVICE=firecrawl`. Startup creates the schema automatically. See [operations](docs/operations.md#local-development-details) for details.

## Documentation

- [API reference](docs/api.md): auth, scrapes, crawls, uploads, search, Ask, health
- [Operations](docs/operations.md): configuration, Kubernetes manifests (kustomize), health checks, timeouts, storage, data and backups, enabling Chrome

## Roadmap

- Vector embeddings and semantic search (pgvector)
- Account recovery and email verification
- Batch (multi-URL) endpoint
- Further SSRF hardening before any internet-facing exposure
