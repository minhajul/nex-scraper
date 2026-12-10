import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadWorkerEnv } from './config/env';
import { FirecrawlClient } from './firecrawl/firecrawl.client';
import {
  HEARTBEAT_FILE,
  HEARTBEAT_INTERVAL_MS,
  POLL_INTERVAL_MS,
  REAP_INTERVAL_MS,
  WORKER_SHUTDOWN_TIMEOUT_MS,
} from './jobs/policy';
import { openJobsRuntime } from './jobs/runtime';
import { errorMessage, logger } from './logger';
import { ScrapeProcessor } from './processor';
import { deleteExpiredRateLimits } from './rate-limit';
import { readStorageConfig, StorageClient } from './storage/storage.client';

async function main(): Promise<void> {
  const env = loadWorkerEnv(process.env);
  logger.info('scraper-worker starting');

  const runtime = await openJobsRuntime(env.DATABASE_URL, (message) => logger.error(message), 5);
  const { repository } = runtime;

  try {
    // Uploads need both the file storage and the converter; without them upload jobs fail with a clear error.
    const storageConfig = readStorageConfig(process.env);
    const storage = storageConfig ? new StorageClient(storageConfig) : undefined;
    const uploads =
      storage && env.FIRECRAWL_CONVERT_URL
        ? { storage, converter: new FirecrawlClient({ baseUrl: env.FIRECRAWL_CONVERT_URL }) }
        : undefined;
    if (!uploads) logger.warn('File conversion is off: set STORAGE_* and FIRECRAWL_CONVERT_URL to convert uploads');
    const processor = new ScrapeProcessor(
      repository,
      new FirecrawlClient({ baseUrl: env.FIRECRAWL_API_URL, apiKey: env.FIRECRAWL_API_KEY }),
      uploads,
    );

    // One job at a time: claim the next queued job, and pause briefly when there is none.
    // Aborting `stopping` ends the loop, and any idle pause at once.
    const stopping = new AbortController();
    const loop = (async () => {
      while (!stopping.signal.aborted) {
        let worked = false;
        try {
          worked = await processor.processNext();
        } catch (error) {
          logger.error(`Claiming a job failed: ${errorMessage(error)}`);
        }
        if (!worked) await sleep(POLL_INTERVAL_MS, undefined, { signal: stopping.signal }).catch(() => {});
      }
    })();

    logger.info('Scraper worker ready — waiting for scrape jobs');

    const reapTimer = setInterval(() => {
      repository
        .reapStaleRunning()
        .then(({ requeued, failed }) => {
          if (requeued.length) logger.warn(`Requeued ${requeued.length} interrupted job(s): ${requeued.join(', ')}`);
          if (failed.length) logger.warn(`Failed ${failed.length} job(s) interrupted again: ${failed.join(', ')}`);
        })
        .catch((error: unknown) => logger.error(`Reaper failed: ${errorMessage(error)}`));
      // Sign-in and Ask limits leave a row per bucket; expired ones are cleared here.
      deleteExpiredRateLimits(runtime.pool).catch((error: unknown) =>
        logger.error(`Clearing expired rate limits failed: ${errorMessage(error)}`),
      );
    }, REAP_INTERVAL_MS);

    // The heartbeat says the process is alive, which is what the liveness probe checks: a database
    // outage is reported but must not get the worker restarted, since it resumes once Postgres is back.
    const beat = (): Promise<void> =>
      runtime.pool
        .query('SELECT 1')
        .then(
          () => undefined,
          (error: unknown) => logger.warn(`Database check failed: ${errorMessage(error)}`),
        )
        .then(() => writeFile(HEARTBEAT_FILE, String(Date.now())))
        .catch((error: unknown) => logger.warn(`Heartbeat not written: ${errorMessage(error)}`));
    await beat();
    const heartbeatTimer = setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);

    const shutdown = async (signal: string): Promise<void> => {
      if (stopping.signal.aborted) return;
      stopping.abort();
      logger.info(`${signal} received — draining`);
      clearInterval(reapTimer);
      clearInterval(heartbeatTimer);
      // Let the running job finish; one still running at the deadline is requeued by the reaper.
      await Promise.race([loop, sleep(WORKER_SHUTDOWN_TIMEOUT_MS, undefined, { ref: false })]);
      try {
        await runtime.close();
      } catch (error) {
        logger.error(`Shutdown failed: ${errorMessage(error)}`);
      }
      process.exit(0);
    };
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('SIGINT', () => void shutdown('SIGINT'));
  } catch (error) {
    await runtime
      .close()
      .catch((cleanupError: Error) => logger.error(`Startup cleanup failed: ${cleanupError.message}`));
    throw error;
  }
}

main().catch((error) => {
  logger.error(`Fatal: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exit(1);
});
