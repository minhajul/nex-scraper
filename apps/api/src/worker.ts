import 'dotenv/config';
import { Pool } from 'pg';
import { PgBoss } from 'pg-boss';
import { loadWorkerEnv } from './config/env';
import { ensureSchema, JobsRepository } from './jobs/repository';
import { FirecrawlClient } from './firecrawl/firecrawl.client';
import { R2Storage } from './storage/r2.storage';
import { ScrapeProcessor } from './processor';
import { logger } from './logger';

const SCRAPE_QUEUE = 'scrape';

/**
 * Worker entrypoint — consumes the pg-boss "scrape" queue. Runs from the
 * same image as the API (k8s overrides the command to `node dist/worker.js`).
 * Framework-free on purpose: no HTTP surface, just the queue loop.
 */
async function main(): Promise<void> {
  const env = loadWorkerEnv(process.env);
  logger.info('scraper-worker starting');

  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 5 });
  await ensureSchema(pool);
  const repository = new JobsRepository(pool);

  const processor = new ScrapeProcessor(
    repository,
    new FirecrawlClient({ baseUrl: env.FIRECRAWL_API_URL, apiKey: env.FIRECRAWL_API_KEY }),
    new R2Storage({
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      bucket: env.S3_BUCKET_NAME,
    }),
  );

  const boss = new PgBoss({ connectionString: env.DATABASE_URL });
  boss.on('error', (error: Error) => logger.error(`pg-boss: ${error.message}`));
  await boss.start();
  await boss.createQueue(SCRAPE_QUEUE);
  await boss.work<{ jobId: string }>(SCRAPE_QUEUE, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      await processor.process(job.data.jobId);
    }
  });

  logger.info('Scraper worker ready — waiting for scrape jobs');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`${signal} received — draining`);
    try {
      await boss.stop({ graceful: true });
    } catch (error) {
      logger.error(`pg-boss stop failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    await pool.end().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  logger.error(`Fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
