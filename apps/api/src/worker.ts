import 'dotenv/config';
import { loadWorkerEnv } from './config/env';
import { openJobsRuntime } from './jobs/runtime';
import { FirecrawlClient } from './firecrawl/firecrawl.client';
import { ScrapeProcessor } from './processor';
import { readStorageConfig, StorageClient } from './storage/storage.client';
import { logger } from './logger';
import { writeFile } from 'node:fs/promises';
import { HEARTBEAT_FILE, HEARTBEAT_INTERVAL_MS, REAP_INTERVAL_MS, SCRAPE_QUEUE } from './jobs/policy';

async function main(): Promise<void> {
  const env = loadWorkerEnv(process.env);
  logger.info('scraper-worker starting');

  const runtime = await openJobsRuntime(env.DATABASE_URL, message => logger.error(message), 5);
  const { repository, boss } = runtime;

  try {
    // Uploads need both the file storage and the converter; without them upload jobs fail with a clear error.
    const storageConfig = readStorageConfig(process.env);
    const storage = storageConfig ? new StorageClient(storageConfig) : undefined;
    const uploads = storage && env.FIRECRAWL_CONVERT_URL
      ? { storage, converter: new FirecrawlClient({ baseUrl: env.FIRECRAWL_CONVERT_URL }) }
      : undefined;
    if (!uploads) logger.warn('File conversion is off: set STORAGE_* and FIRECRAWL_CONVERT_URL to convert uploads');
    const processor = new ScrapeProcessor(
      repository,
      new FirecrawlClient({ baseUrl: env.FIRECRAWL_API_URL, apiKey: env.FIRECRAWL_API_KEY }),
      uploads,
    );

    await boss.work<{ jobId: string }>(SCRAPE_QUEUE, { batchSize: 1 }, async (jobs) => {
      for (const job of jobs) {
        await processor.process(job.data.jobId);
      }
    });

    logger.info('Scraper worker ready — waiting for scrape jobs');

    const reapTimer = setInterval(() => {
      repository
        .reapStaleRunning()
        .then((ids) => {
          if (ids.length > 0) {
            logger.warn(`Reaped ${ids.length} interrupted job(s): ${ids.join(', ')}`);
          }
        })
        .catch((error: unknown) =>
          logger.error(`Reaper failed: ${error instanceof Error ? error.message : String(error)}`),
        );
    }, REAP_INTERVAL_MS);

    const beat = (): Promise<void> =>
      runtime.pool
        .query('SELECT 1')
        .then(() => writeFile(HEARTBEAT_FILE, String(Date.now())))
        .catch((error: unknown) =>
          logger.warn(`Heartbeat skipped: ${error instanceof Error ? error.message : String(error)}`),
        );
    await beat();
    const heartbeatTimer = setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);

    let shuttingDown = false;
    const shutdown = async (signal: string): Promise<void> => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info(`${signal} received — draining`);
      clearInterval(reapTimer);
      clearInterval(heartbeatTimer);
      try {
        await runtime.close();
      } catch (error) {
        logger.error(`Shutdown failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      process.exit(0);
    };
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('SIGINT', () => void shutdown('SIGINT'));
  } catch (error) {
    await runtime.close().catch((cleanupError: Error) => logger.error(`Startup cleanup failed: ${cleanupError.message}`));
    throw error;
  }
}

main().catch((error) => {
  logger.error(`Fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
