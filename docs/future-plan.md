# Future plan

## Upload files (multiple at a time)

### Goal

Let users upload files instead of a URL, several in one go. After upload, everything works like a
scrape today: progress, Markdown in the library, Copy/Download, retry, search and Q&A.

### Approach

The job pipeline stays the same; only the first step changes from "fetch a URL" to "convert the
uploaded file to Markdown". The Markdown and the `pages` table in Postgres, history and the
details page are reused as-is.

1. **One job per file.** Each file gets its own status, retry and details page, so one bad file
   doesn't fail the batch. An optional `batch_id` can group them in the UI.
2. **Upload directly to object storage.** Original files are binary and can be large, so they
   belong in an S3-compatible store rather than Postgres: add a self-hosted RustFS deployment
   (Apache 2.0, 1.0 GA) to the cluster. The API returns presigned PUT URLs; the browser uploads
   each file to `uploads/<ownerId>/<jobId>/<filename>`, then the API queues the jobs. Large files never pass
   through the Next.js proxy (`apps/web/src/app/api/[...path]/route.ts`) or the API, which today
   only handle small JSON bodies. Keeping the original lets retry convert it again.
3. **Convert to Markdown in the worker.** Firecrawl Local parses PDFs and Office documents
   locally, but only from a URL it fetches, and it refuses private addresses by default; check
   whether a short-lived presigned RustFS URL works with `--allow-private` scoped safely, or use a
   local converter in the worker. Images need OCR or a vision model (Claude can read them).
4. **Database.** Add `upload` to the `jobs.kind` check constraint, plus columns for the original
   file name and its object key (used where `url` is today).
5. **UI.** A third mode, "Upload files", next to Single page / Whole website on the dashboard, with
   a multi-file drop zone. The scrapes list and details page show the file name and a file icon.

### Limits to decide

- Allowed types, validated from file contents (magic bytes), not only the extension or
  `Content-Type`.
- Maximum file size (e.g. 25 MB) and files per upload (e.g. 10).
- Per-user upload rate limit or quota.

### Deployment

- RustFS needs a volume and network policies allowing only the API and worker to reach it.
