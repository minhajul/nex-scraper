# POC simplification plan

## Goal and scope

Build a small, dependable product that proves the scrape workflow. Prioritize correct behavior, readable code, and a repeatable way to run it. Introduce additional architecture only when an actual product requirement needs it.

Preserve the existing contract:

1. `POST /api/scrape` validates a URL and returns `202` after accepting the job.
2. A worker calls Firecrawl, stores Markdown in R2, and updates the job.
3. `GET /api/scrape/:id` returns durable status and result metadata.

Keep NestJS, PostgreSQL, pg-boss, separate API and worker entrypoints, and the shared Docker image. Use the existing Kubernetes deployment if that is where the POC runs. A framework rewrite or queue replacement is unnecessary for this plan.

There are three small phases. Complete the behavior fixes first; cleanup is useful only if it makes the code easier to maintain.

## Implementation status

Phase 1 is implemented on the existing `main` branch in three commits:

- `4d3e852`: fix public-IP validation ranges and IPv6 literal handling.
- `5466a80`: use job-specific storage keys and guard database job transitions.
- `0d5419a`: centralize execution budgets, disable automatic retries, and align worker shutdown and stale-job recovery.

Current settings in `apps/api/src/jobs/policy.ts`: Firecrawl 90s, R2 upload 30s, application database queries 5s, worker drain 150s, queue expiry 180s, and stale-running recovery after 210s on a 60s interval. Kubernetes allows 180s for worker termination.

Startup updates existing queue defaults; messages already published retain their original options. Conditional domain transitions prevent terminal jobs from executing again.

Validation: 12 focused tests pass, including actual HTTP cancellation against unresponsive local services. The Docker end-to-end suite passes 32 assertions plus storage-outage and terminal queue-failure checks. Runtime smoke checks also passed: SIGTERM during a 35-second scrape completed the job before exit, and a restarted worker reaped a SIGKILL-interrupted job with one attempt recorded. The crash fixture’s row age was advanced to avoid waiting 210s; the real 60s reaper interval was retained.

Phase 2 is implemented in `664d93b`. The API creates the domain row and queue message through the same checked-out PostgreSQL client and returns success after commit. Publication failures and null queue results roll back both writes; connections are released, and connections that cannot roll back are discarded. The previous compensating failed-row update is removed. Client-facing enqueue errors omit database details.

Phase 2 validation: the build and all 12 focused tests pass. The end-to-end suite passes 31 existing assertions, six atomic-submission checks (success and pre-commit visibility, failure before queue insertion, failure after both inserts, null queue result, abrupt connection loss, and the HTTP error contract), plus storage-outage and terminal queue-failure checks. The connection-loss check discards a real transaction connection without committing; it does not simulate an entire API process restart.

Phase 3 is implemented in two commits:

- `bc426bd`: share database/queue setup and cleanup in `src/jobs/runtime.ts`, release partially initialized resources, and remove unused vector-extension bootstrap.
- `bac9d6e`: pin fake S3 as a development dependency, use lockfile installation, simplify its runner, run the suite on standard PostgreSQL, and add runtime lifecycle checks.

Explicit response mapping, the advisory-locked schema bootstrap, separate entrypoints, deployment manifests, and the existing persistent-database image are retained. The Makefile includes focused tests and service-based database port forwarding (`make forward SERVICE=db`); the README explains local startup and the remaining POC boundaries.

Phase 3 validation: the build and 12 focused tests pass. End-to-end checks cover the scrape flow, atomic submission, no vector extension, idempotent shutdown, startup-failure cleanup, and storage outages. A runtime smoke check also confirms that the refactored worker completes a 35-second active scrape before exiting on SIGTERM. All three phases are implemented; further architecture changes should follow observed product needs.

## Baseline findings behind this plan

- Before Phase 1, the private IPv4 range labeled `10/8` only blocked `10.0/16`. This is now corrected and covered by boundary tests.
- Before Phase 1, retry and expiry settings were implicit and inconsistent with the application reaper. Explicit queue settings now apply to new and existing queues, and upload retries are disabled.
- Before Phase 2, job creation and queue publication were separate writes. Both records now commit in one PostgreSQL transaction.
- Before Phase 1, storage keys could collide for requests for the same URL in one second. New objects now use `scrapes/<jobId>.md`.
- Before Phase 3, startup tried to enable pgvector for a future feature. The application now boots without enabling or requiring the extension.

The original review included a successful TypeScript build and a direct reproduction of the IPv4 bug. Implementation verification is recorded above.

## Phase 1 — Fix the behavior that can break trust (implemented)

### Work

- Correct the `10/8` boundary and check the other declared address ranges, including `0/8`. Retain URL validation and API-key authentication.
- Set `retryLimit: 0` explicitly. For this POC, a failed job stays failed; submitting a new job is the retry mechanism. Apply the policy to existing queues as well as new ones.
- Keep timeout settings in one small shared file. Bound Firecrawl calls and R2 uploads, including upload retries. Align queue expiry, the stale-job threshold, and shutdown time with the full processing budget and a margin.
- Keep the existing stale-job reaper. It provides basic recovery after a worker crash; queue expiry alone does not update your jobs table.
- Replace storage-key generation with `scrapes/<jobId>.md`. Preserve historical stored keys.
- Skip jobs that are already terminal. Use a conditional queued-to-running update to claim a job, and conditional running-to-terminal updates to avoid overwriting a terminal result. No new state-machine library is needed.

### Done when

- Private addresses outside `10.0/16` are rejected, and public-address validation still works.
- A processing error becomes terminal and does not trigger an automatic retry.
- Two jobs for the same URL store separate objects; duplicate delivery of a completed job performs no new scrape.
- Killing a worker during a scrape eventually leaves the job failed rather than running forever, once a worker is available to run the reaper.
- Slow dependencies time out, and a normal scrape has enough time to complete without being reaped.

## Phase 2 — Make accepting a job reliable (implemented)

### Work

- Create the domain job and pg-boss message in one PostgreSQL transaction, using the same checked-out database client.
- Use the installed pg-boss transactional-send adapter. Keep the adapter small and local; a general transaction framework or outbox is unnecessary.
- Commit only if both writes succeed. Roll back on failure, including a null queue-publication result, and release the client.
- Return `202` only after commit. Remove the compensating failed-row update used for publication failures.
- Keep the successful API response unchanged. Return a useful enqueue error without exposing connection strings or internal details.

### Done when

- An accepted job has both a committed domain row and a queue message.
- A publication failure commits neither record.
- A worker cannot receive the message before the domain row commits.
- Restarting the API between the two writes cannot leave a committed job without a message.

A response can still be lost after commit. A client submitting again may create another job; client request deduplication is outside this POC scope. Firecrawl, R2, and PostgreSQL also do not share a transaction, so do not promise exactly-once execution.

## Phase 3 — Remove friction and stop (implemented)

### Work

- Share queue name and policy constants. Extract a small database/queue setup helper only if it clearly removes repeated logic; keep API and worker resource ownership obvious.
- Preserve graceful shutdown and release resources on startup failure. Keep worker credentials out of the API environment requirements.
- Remove the unused vector-extension bootstrap. Keep the current database image for an existing deployment; changing a persistent database image is a separate task.
- Keep the current advisory-locked schema bootstrap. Add versioned migrations when a real schema change needs them.
- Keep explicit response mapping if it is easy to read. Saving a few lines is not a reason to expose internal fields or couple the API more tightly to storage.
- Keep the existing manifests, Makefile, and deploy script. Fix misleading comments and document the small number of settings needed to run the POC. Do not add Kustomize, an application Helm chart, or a second deployment stack for this refactor.
- Put the fake S3 dependency in the development dependency lockfile if the test suite remains in use, so each test run does not install it into a temporary directory.
- Update the README with the actual retry policy, key layout, startup instructions, and known limitations.

### Done when

- A developer can follow the README to start both entrypoints and complete a scrape.
- The API starts without Firecrawl or R2 credentials.
- Startup and shutdown behavior remains predictable.
- Configuration matches the code, and unused feature setup is removed.
- No new service, framework, or deployment tool is required.

## Verification proportional to the POC

Keep the existing end-to-end suite. Add focused checks for the meaningful failure boundaries:

- URL validation at private-address boundaries.
- Queue-publication rollback.
- Distinct storage keys and duplicate job delivery.
- Worker interruption and eventual terminal status.

Run `make build` and `make e2e` for changes to runtime behavior. Check interruption and shutdown locally with a manual smoke test if automating them would require a large harness. Documentation-only changes need a diff and link check.

Before calling the POC solid, verify one successful scrape, one dependency failure, and one worker restart. Logs should identify the job and explain the failure. A metrics platform, exhaustive test matrix, and load-testing project are unnecessary at this stage.

## Product boundaries and later triggers

The POC is ready for use when accepted jobs can be accounted for, results do not overwrite each other, failures are visible, and the workflow is repeatable. These are the baseline best practices for this plan.

Keep the remaining limitations explicit:

| Boundary | Current approach | Revisit when |
|---|---|---|
| Transient failures | Manual retry creates a new job and preserves the failed attempt | Real usage shows manual retries are a recurring problem |
| Worker interruption | Reaper marks stale work failed | Automatic recovery becomes a product requirement |
| Upload succeeds, database update fails | An orphaned R2 object may remain | Storage cleanup becomes a measurable operational problem |
| Schema evolution | Locked, additive startup bootstrap | A change needs a data backfill or rollback |
| Scraper network access | Existing URL checks; DNS rebinding and redirects remain limitations | Before exposing scraping to untrusted users, enforce private-network blocking at the fetch/egress boundary |
| Request volume | User sessions plus an operator key; authentication rate limits | External access or measured traffic requires abuse protection |
| Embeddings and downstream events | Deferred | A concrete search feature or independent consumer needs them |

Kafka, automatic retry orchestration, a NestJS rewrite, generalized infrastructure abstractions, and additional deployment tooling are outside this plan. Revisit them against observed needs rather than adding them as preparation.

Stop after these phases and use the product. The next change should solve a problem observed in the POC or deliver a specific user-facing feature.

## Running the POC

Use `make run` on the existing local Kubernetes cluster. It builds and loads the API/worker and Next.js images, generates missing credentials, deploys the stack, creates the local S3 bucket, and forwards Next.js to localhost:3000. Create an email/password account to use the browser. Existing secrets and persistent volumes survive reruns. `make scrape URL=https://example.com` reads the key automatically; `make key` shows it for another client. `make build` installs dependencies as needed.

Local S3 storage is an explicitly chosen POC convenience: no Cloudflare account is required. Firecrawl runs one worker per queue, without extraction workers and with one small prefetch worker for website crawls. Keep the cluster local and use the scrape flow before adding more infrastructure.

Verified on OrbStack on 2026-10-07: all 12 focused tests passed; a real example.com scrape completed and its 1,342-byte Markdown object was read back from local S3. A second `make run` preserved all three credential secrets, the completed job and its object, and automatically forwarded the ready API to localhost:3000. Your configured API key was preserved. kind and minikube loading paths are provided but were not tested here.

## Basic web interface (earlier implementation)

Before the Next.js frontend, the API served one HTML page at `/`, with no frontend framework, extra package or service. Users connect with the existing API key, submit URLs, follow live status, select from the latest 25 jobs, view details, and read/copy/download stored Markdown. History and content endpoints require API-key authentication; content is displayed as plain text. API storage credentials are optional for startup but required for reading results, and are injected by Kubernetes.

Validation: 16 focused tests passed, including content status checks, safe storage errors and stalled-download cancellation. The end-to-end suite passed 41 primary assertions plus atomic publication, runtime cleanup and storage-outage checks.

The deployed Kubernetes page was checked in a browser, including invalid-key handling and the narrow-screen layout. Deployed history and content endpoints successfully read the existing completed job and its 1,342-byte Markdown object.

## JavaScript rendering fix

On 2026-10-08, `cereon.app` returned HTTP 200 but both engines produced empty Markdown before JavaScript rendered the page. A three-second Firecrawl `waitFor` resolved the failure. The worker now includes that wait within its existing 90-second scrape budget, and provider errors show the code and readable message instead of truncated JSON.

Verified: 18 focused tests and the end-to-end suite passed. After deployment, application job `ce16caf5-5003-4463-b398-587673ba6b91` completed for `https://cereon.app`; the content endpoint read its 15,881-byte Markdown object successfully. Failed historical jobs stay failed; resubmit to retry. The wait adds three seconds to fresh browser scrapes and does not guarantee success for every JavaScript or protected site.

## Bounded website crawling

Website mode uses the existing submission endpoint, job row, pg-boss queue, worker, storage and result view. It follows discoverable same-hostname links through Firecrawl, up to 25 pages, without external links or subdomains. Each website job produces one combined Markdown object with source URLs. Page counts and partial-result warnings appear in the interface. No new service or frontend package is needed.

Crawls have a 10-minute provider budget, 11-minute queue expiry, 30-second request deadlines and periodic progress updates. Handled failures attempt to cancel Firecrawl. The existing worker shutdown budget remains 150 seconds; abrupt termination may leave the upstream crawl running, and interrupted domain jobs eventually fail through the reaper. Failed jobs require resubmission.

Validated with 24 focused tests and 46 main end-to-end assertions plus the atomic submission, cleanup and outage checks. Tests cover crawl scope, pagination, filtering, empty results, cancellation, deadlines, persistence and the stored combined content.

Live verification on 2026-10-08: website job `8984eaf8-00e8-447c-9177-22d594eced99` crawled `https://cereon.app`, saved 8 readable pages from 9 attempted pages, and returned a warning for one failed page. The combined 57,000-byte Markdown object was retrieved and its source URL count matched the saved page count. One small Firecrawl prefetch worker was enabled because crawl jobs need it to move queued pages into processing. The website selector was checked in the browser.


## Next.js workspace and accounts

Added at the user’s request after the three simplification phases. `apps/web` owns the Next.js App Router interface; `apps/api` serves JSON only. Keep the frontend as a small separate package and image, without a monorepo tool, extra state library, UI framework or identity provider.

Delivered pages: landing, registration, sign-in, URL submission dashboard, paginated scrape history and details. Details poll active jobs and display saved Markdown as text. Failed jobs offer manual retry, creating a fresh job while preserving the old failure. Copy and authenticated Markdown downloads are available.

Authentication uses existing PostgreSQL: users with salted scrypt password hashes and revocable seven-day sessions, stored as token hashes. Next.js keeps the token in an HttpOnly, SameSite cookie and forwards requests to NestJS. Every job listing, status/content read and retry is scoped to the signed-in user. Old jobs are retained under the trusted operator API-key workflow. Browser users do not need an API key.

`make run` builds and deploys both images and opens the web app on port 3000. `make forward` reconnects to the web app; `make forward SERVICE=api LOCAL_PORT=3001` supports frontend development with `make dev`. CLI scraping continues through the same-origin proxy. Existing credentials, accounts, sessions, job history and S3 objects survive deployments.

Validation on 2026-10-08: Next.js production build and TypeScript checks passed; all 24 focused API tests passed. The isolated end-to-end suite passed 44 scrape assertions, 32 account/frontend assertions, atomic-publication and runtime-cleanup checks, plus the storage-outage failure case. Coverage includes registration, wrong passwords, private job access, retries, pagination, session expiry/revocation, cookie flags, origin checks, authentication rate limiting and Markdown download headers. Runtime API dependencies were patched; the production dependency audit reports zero known vulnerabilities.

Browser verification on OrbStack included registration, a real single-page scrape, displayed Markdown, Copy, an authenticated Markdown download, a cleared URL form and the phone-sized dashboard. Retry was checked using a deliberately failed fixture in a separate test account; the new job completed through the real worker, leaving the failed fixture intact.

POC boundaries: no email verification, password reset, social sign-in or teams. Authentication limits apply to the connecting IP, so users behind the local Next.js proxy share its limit. Local HTTP cookies use `COOKIE_SECURE=false`; HTTPS hosting requires `true`. Scrape quotas and network-boundary hardening remain later work before opening the product to untrusted users.

The production frontend build uses Webpack, two page-generation workers and a 768 MiB Node heap limit inside Docker to reduce pressure on the small local cluster. The development server retains the default Next.js compiler.
