import type { PgBoss } from 'pg-boss';

export const SCRAPE_QUEUE = 'scrape';
export const SCRAPE_TIMEOUT_MS = 90_000;
export const SCRAPE_RENDER_WAIT_MS = 3_000;
export const CRAWL_PAGE_LIMIT = 25;
export const CRAWL_TIMEOUT_MS = 600_000;
export const CRAWL_QUEUE_OPTIONS = { retryLimit: 0, expireInSeconds: 660 };
export const UPLOAD_TIMEOUT_MS = 30_000;
export const DATABASE_TIMEOUT_MS = 5_000;

export const WORKER_SHUTDOWN_TIMEOUT_MS = 150_000;
export const SCRAPE_QUEUE_OPTIONS = { retryLimit: 0, expireInSeconds: 180 };
export const STALE_JOB_SECONDS = 210;
export const REAP_INTERVAL_MS = 60_000;
export const HEARTBEAT_FILE = '/tmp/worker-heartbeat';
export const HEARTBEAT_INTERVAL_MS = 15_000;

export async function ensureScrapeQueue(boss: PgBoss): Promise<void> {
  await boss.createQueue(SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS);

  await boss.updateQueue(SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS);
}
