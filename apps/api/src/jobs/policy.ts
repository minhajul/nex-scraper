import type { PgBoss } from 'pg-boss';

export const SCRAPE_QUEUE = 'scrape';
export const SCRAPE_TIMEOUT_MS = 90_000;
export const UPLOAD_TIMEOUT_MS = 30_000;
export const DATABASE_TIMEOUT_MS = 5_000;

// 90s scrape + 30s upload + bounded DB updates fit within a 150s drain.
// Queue expiry and stale recovery allow further margins for scheduling.
export const WORKER_SHUTDOWN_TIMEOUT_MS = 150_000;
export const SCRAPE_QUEUE_OPTIONS = { retryLimit: 0, expireInSeconds: 180 };
export const STALE_JOB_SECONDS = 210;
export const REAP_INTERVAL_MS = 60_000;

export async function ensureScrapeQueue(boss: PgBoss): Promise<void> {
  await boss.createQueue(SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS);
  // createQueue does not replace settings on queues from earlier deployments.
  await boss.updateQueue(SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS);
}
