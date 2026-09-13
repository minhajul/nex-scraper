import { createHash } from 'node:crypto';
import { logger } from './logger';
import { FirecrawlClient } from './firecrawl/firecrawl.client';
import { R2Storage } from './storage/r2.storage';
import { JobsRepository } from './jobs/jobs.repository';

/**
 * Consumes one scrape job: Firecrawl scrape -> markdown upload to R2 ->
 * update the job row. Errors are persisted on the row, then re-thrown so
 * pg-boss records the failure on the queue side as well (retries are
 * disabled by default — re-POST to retry).
 */
export class ScrapeProcessor {
  constructor(
    private readonly repository: JobsRepository,
    private readonly firecrawl: FirecrawlClient,
    private readonly storage: R2Storage,
  ) {}

  async process(jobId: string): Promise<void> {
    const job = await this.repository.getJobById(jobId);
    if (!job) {
      logger.warn(`Job ${jobId} not found in jobs table — skipping`);
      return;
    }

    await this.repository.markRunning(jobId);
    logger.info(`Job ${jobId} running: ${job.url}`);

    try {
      const { markdown, title } = await this.firecrawl.scrapeMarkdown(job.url);
      const key = buildStorageKey(job.url);
      const stored = await this.storage.putText(key, markdown);
      await this.repository.markCompleted(jobId, {
        bucket: stored.bucket,
        key: stored.key,
        title,
        sizeBytes: stored.sizeBytes,
      });
      logger.info(
        `Job ${jobId} completed -> ${stored.bucket}/${stored.key} (${stored.sizeBytes} bytes)`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.repository.markFailed(jobId, reason);
      logger.error(`Job ${jobId} failed: ${reason}`);
      throw error;
    }
  }
}

/** scrapes/<yyyy-mm-dd>/<hostname>-<sha1(url)[:8]>-<hhmmss>.md */
function buildStorageKey(url: string): string {
  const { hostname } = new URL(url);
  const host = hostname.replace(/[^a-z0-9.-]/gi, '-');
  const hash = createHash('sha1').update(url).digest('hex').slice(0, 8);
  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const time = now.slice(11, 19).replace(/:/g, '');
  return `scrapes/${day}/${host}-${hash}-${time}.md`;
}
