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
