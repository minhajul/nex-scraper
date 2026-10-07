# POC simplification plan

## Goal and scope

Build a small, dependable product that proves the scrape workflow. Prioritize correct behavior, readable code, and a repeatable way to run it. Introduce additional architecture only when an actual product requirement needs it.

Preserve the existing contract:

1. `POST /api/scrape` validates a URL and returns `202` after accepting the job.
2. A worker calls Firecrawl, stores Markdown in R2, and updates the job.
3. `GET /api/scrape/:id` returns durable status and result metadata.

Keep NestJS, PostgreSQL, pg-boss, separate API and worker entrypoints, and the shared Docker image. Use the existing Kubernetes deployment if that is where the POC runs. A framework rewrite or queue replacement is unnecessary for this plan.

There are three small phases. Complete the behavior fixes first; cleanup is useful only if it makes the code easier to maintain.

## Findings behind this plan

- The private IPv4 range labeled `10/8` only blocks `10.0/16`. Direct checks accepted `10.1.2.3` and `10.255.255.254`.
- Retry and expiry settings are implicit. The installed pg-boss code defaults to two retries and a fifteen-minute expiry, while comments describe disabled retries and the application reaps running jobs after five minutes. Inspect the existing database queue settings before changing them.
- Creating a job and publishing its queue message are separate writes. A crash between them can leave an accepted job stranded.
- Storage keys use URL hashing and timestamps at second resolution. Two requests for the same URL in one second can overwrite one object.
- Some setup supports future features, such as pgvector, rather than today's scrape flow.

Review validation: the TypeScript build passed and the IPv4 bug was reproduced directly. The Docker end-to-end suite was not run during the review.

## Phase 1 — Fix the behavior that can break trust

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

## Phase 2 — Make accepting a job reliable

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

## Phase 3 — Remove friction and stop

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
| Transient failures | Failed jobs require resubmission | Real usage shows manual retries are a recurring problem |
| Worker interruption | Reaper marks stale work failed | Automatic recovery becomes a product requirement |
| Upload succeeds, database update fails | An orphaned R2 object may remain | Storage cleanup becomes a measurable operational problem |
| Schema evolution | Locked startup bootstrap | The schema needs its first alteration or data migration |
| Scraper network access | Existing URL checks; DNS rebinding and redirects remain limitations | Before exposing scraping to untrusted users, enforce private-network blocking at the fetch/egress boundary |
| Request volume | Shared API key, no rate limiter | External access or measured traffic requires abuse protection |
| Embeddings and downstream events | Deferred | A concrete search feature or independent consumer needs them |

Kafka, automatic retry orchestration, a NestJS rewrite, generalized infrastructure abstractions, and additional deployment tooling are outside this plan. Revisit them against observed needs rather than adding them as preparation.

Stop after these phases and use the product. The next change should solve a problem observed in the POC or deliver a specific user-facing feature.
