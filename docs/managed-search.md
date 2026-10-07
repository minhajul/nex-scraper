# Managed search POC

The dashboard now has a private search form backed by `POST /api/search`.
Firecrawl still runs through pg-boss. Each new account-owned scrape stores:

- The existing combined Markdown download at `scrapes/<job-id>.md`.
- One Markdown document per page at `documents/<user-id>/<job-id>/<page>.md`.
- The page's storage key, URL and title in PostgreSQL alongside the job.

Cloudflare AI Search retrieves passages from R2. The API applies a user folder
prefix filter before retrieval, then checks returned object keys against that
user's completed jobs in PostgreSQL. Operator API keys cannot search: use an
account session. No token, account ID or Cloudflare URL is sent to the browser.
Failed or interrupted jobs remain excluded even if some files reached R2.

## One-time Cloudflare setup

The default local S3 service keeps normal scraping working, but Cloudflare cannot
index it. Search needs a real Cloudflare R2 bucket and an AI Search instance.

1. Create an R2 bucket and an S3 access key with read/write access to that bucket.
2. Create an AI Search instance using that bucket as its data source. Include only
   the `/documents/**` path pattern; exclude `/scrapes/**` to avoid indexing combined copies.
   Keep folder metadata available for retrieval filtering. Custom metadata schemas
   are not required: isolation uses the built-in `folder` field.
3. Create an account API token with AI Search Run and Edit permissions. Keep the
   instance private; all browser requests go through the authenticated API.
4. Put credentials in `k8s/secrets.local.yaml` (ignored by Git):

   Edit `k8s/secrets.local.yaml` (template available at `k8s/secrets.local.yaml.example`):
   ```yaml
   apiVersion: v1
   kind: Namespace
   metadata:
     name: nex-scraper
   ---
   apiVersion: v1
   kind: Secret
   metadata:
     name: r2-credentials
     namespace: nex-scraper
   type: Opaque
   stringData:
     S3_ENDPOINT: "https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com"
     S3_ACCESS_KEY_ID: "YOUR_R2_ACCESS_KEY"
     S3_SECRET_ACCESS_KEY: "YOUR_R2_SECRET"
     S3_BUCKET_NAME: "YOUR_BUCKET"
   ---
   apiVersion: v1
   kind: Secret
   metadata:
     name: ai-search-credentials
     namespace: nex-scraper
   type: Opaque
   stringData:
     CLOUDFLARE_ACCOUNT_ID: "YOUR_ACCOUNT_ID"
     CLOUDFLARE_API_TOKEN: "YOUR_AI_SEARCH_TOKEN"
     AI_SEARCH_INSTANCE: "YOUR_INSTANCE_NAME"
     AI_SEARCH_NAMESPACE: "default"
     CLOUDFLARE_AI_MODEL: "@cf/meta/llama-3.1-8b-instruct"
   ```

   Apply it manually with:
   ```sh
   make secrets
   ```
   *(Or simply run `make run`, which automatically applies `k8s/secrets.local.yaml` if present).*

   Then deploy/start the application:
   ```sh
   make run
   ```

Kubernetes retains the credentials across future `make run` calls. For local API development, put the same settings in `apps/api/.env` instead. Cloudflare credentials are optional: scraping and account pages still start without them, and search/ask return a clear 503 setup message if missing.

## Check the feature

Sign in, scrape a new URL, and wait for completion. Run a data-source sync in
Cloudflare AI Search and wait for indexing, then search from the dashboard.
Cloudflare sync is asynchronous (default six hours, configurable to at least
15 minutes). Scrape completion does not imply index completion.

Search shows passages with their original page URL and a link to the scrape.
No matching passages can mean there are no relevant indexed documents yet.
Provider failures produce a retryable message without exposing provider details.

Older scrapes are not migrated automatically. Collect them again to create the
page documents and ownership manifest. Switching the configured storage affects
new uploads; old downloads need their original storage to remain reachable or a
separate migration. Use a dedicated bucket/instance for this application.

## API

### 1. Semantic search (/search) — for Agents & Direct Retrieval

```http
POST /api/search
Authorization: Bearer <account-session-token-or-api-key>
X-Owner-Id: <user-id-if-operator-key>
Content-Type: application/json

{"query":"What are the pricing options?","limit":10}
```

The response is `{query, results}`. Each result includes `id`, `score`, `text`,
`jobId`, `title` and `url`. Queries are trimmed and limited to 1,000 characters;
results can be limited up to 50 passages (default 20).

### 2. Grounded Q&A (/ask) — for Humans & Conversational Agents

```http
POST /api/ask
Authorization: Bearer <account-session-token-or-api-key>
X-Owner-Id: <user-id-if-operator-key>
Content-Type: application/json

{"question":"What are the pricing options?","topK":5}
```

The response is `{question, answer, citations}`. The answer is synthesized
using Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`), strictly grounded
in the retrieved Markdown passages, with inline citations pointing to `citations: [{ id, jobId, title, url, text }]`.


## Validation

`make test` checks provider requests, private filtering, validation, document
uploads and failure handling. `make e2e` checks actual PostgreSQL manifests,
account isolation, failed-job exclusion, frontend sessions and CSRF protection.
Provider responses are mocked in automated tests; real Cloudflare retrieval
requires the setup above.

References: [Search REST API](https://developers.cloudflare.com/ai-search/api/search/rest-api/),
[folder filtering](https://developers.cloudflare.com/ai-search/configuration/retrieval/filtering/),
[R2 source](https://developers.cloudflare.com/ai-search/configuration/data-source/r2/),
[syncing](https://developers.cloudflare.com/ai-search/configuration/indexing/syncing/).
