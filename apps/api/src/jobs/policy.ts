export const SCRAPE_TIMEOUT_MS = 90_000;
export const CRAWL_PAGE_LIMIT = 25;
export const CRAWL_TIMEOUT_MS = 600_000;
export const DATABASE_TIMEOUT_MS = 5_000;

/** How often an idle worker looks for a queued job. */
export const POLL_INTERVAL_MS = 1_000;
export const WORKER_SHUTDOWN_TIMEOUT_MS = 150_000;
export const STALE_JOB_SECONDS = 210;
/** Runs a job gets: one interrupted (a deploy, a crash) is requeued until it has had this many. */
export const MAX_JOB_ATTEMPTS = 2;
/** Jobs one user may have queued or running at once; more are refused with 429. */
export const MAX_ACTIVE_JOBS_PER_USER = 20;
export const REAP_INTERVAL_MS = 60_000;
export const HEARTBEAT_FILE = '/tmp/worker-heartbeat';
export const HEARTBEAT_INTERVAL_MS = 15_000;
