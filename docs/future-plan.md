# Future plan

## Index new scrapes in AI Search right away

### Problem

AI Search reads `documents/` from R2 through scheduled sync jobs, every 6 hours by default.
A finished scrape stays unsearchable until the next sync runs.

### Plan

After the worker writes a job's `documents/` files (`apps/api/src/processor.ts`), ask AI Search
to start a sync job:

```
POST https://api.cloudflare.com/client/v4/accounts/{account}/ai-search/namespaces/{namespace}/instances/{instance}/jobs
Authorization: Bearer {CLOUDFLARE_API_TOKEN}
```

- Reuse the account, namespace, instance and token from `apps/api/src/search/config.ts`. Add a
  `sync()` method next to `search()` in `apps/api/src/search/search.client.ts`.
- **Throttle:** AI Search accepts at most one sync trigger every 30 seconds. Trigger at most once
  per 30 seconds in the worker, and if more documents land inside that window, run one trailing
  sync when it ends. A sync picks up every new or changed file, so one call covers many jobs.
- **Best effort:** a failed trigger must not fail the scrape. Log it; the scheduled sync still
  catches up later.
- Skip it when AI search isn't configured (`isSearchConfigured`).
- **Token permission:** the API token needs AI Search edit access, not only search/read.

### Notes

- Indexing still takes a short while after the trigger. This removes the up-to-6-hour wait, not
  the processing time.
- Manual equivalent for testing: `npx wrangler ai-search jobs create <INSTANCE_NAME>`.
- Alternatives considered:
  - Lower the instance's sync interval (minimum 1 hour). No code, but still slow.
  - Move to AI Search built-in storage, which indexes each file on upload. This is a bigger
    migration away from R2 `documents/`.

### References

- [AI Search – Syncing](https://developers.cloudflare.com/ai-search/configuration/indexing/syncing/)
- [AI Search – REST API (jobs)](https://developers.cloudflare.com/ai-search/api/instances/rest-api/)

## Upload files (multiple at a time)

### Goal

Let users upload files instead of a URL, several in one go. After upload, everything works like a
scrape today: progress, Markdown in the library, Copy/Download, retry, and AI search.

### Approach

The job pipeline stays the same; only the first step changes from "fetch a URL" to "convert the
uploaded file to Markdown". Storage in `scrapes/` and `documents/`, indexing, history and the
details page are reused as-is.

1. **One job per file.** Each file gets its own status, retry and details page, so one bad file
   doesn't fail the batch. An optional `batch_id` can group them in the UI.
2. **Upload directly to R2.** The API returns presigned R2 PUT URLs; the browser uploads each file
   to `uploads/<ownerId>/<jobId>/<filename>`, then the API queues the jobs. Large files never pass
   through the Next.js proxy (`apps/web/src/app/api/[...path]/route.ts`) or the API, which today
   only handle small JSON bodies. Keeping the original lets retry convert it again.
3. **Convert to Markdown in the worker.** Workers AI "to Markdown" conversion, called over the
   Cloudflare REST API with the existing account and token, is the likely fit (PDF, Word, Excel,
   CSV, HTML, images). Check the current supported formats, limits and pricing before building.
   Firecrawl can't help here: it only parses files it fetches from a URL.
4. **Database.** Add `upload` to the `jobs.kind` check constraint, plus columns for the original
   file name and its R2 key (used where `url` is today).
5. **UI.** A third mode, "Upload files", next to Single page / Whole website on the dashboard, with
   a multi-file drop zone. The scrapes list and details page show the file name and a file icon.

### Limits to decide

- Allowed types, validated from file contents (magic bytes), not only the extension or
  `Content-Type`.
- Maximum file size (e.g. 25 MB) and files per upload (e.g. 10).
- Per-user upload rate limit or quota.

### Deployment

- The worker will call `api.cloudflare.com` for conversion. Check that `k8s/network-policies.yaml`
  allows that egress from the worker (today only the API calls Cloudflare).
- Pairs well with the AI Search sync trigger above, so uploaded files become searchable quickly.
