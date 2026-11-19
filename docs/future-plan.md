# Future plan

## Upload files (multiple at a time)

### Goal

Let users upload files instead of a URL, several in one go. After upload, everything works like a
scrape today: progress, Markdown in the library, Copy/Download, retry, search and Q&A.

### Approach

The job pipeline stays the same; only the first step changes from "fetch a URL" to "convert the
uploaded file to Markdown". Storage in `scrapes/`, the `pages` table, history and the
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
