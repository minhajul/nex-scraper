import { logger } from './logger';
import { FirecrawlClient } from './firecrawl/firecrawl.client';
import { R2Storage } from './storage/r2.storage';
import { JobsRepository } from './jobs/repository';

export class ScrapeProcessor {
  constructor(
    private readonly repository: JobsRepository,
    private readonly firecrawl: FirecrawlClient,
    private readonly storage: R2Storage,
  ) {}

  async process(jobId: string): Promise<void> {
    const job = await this.repository.claimJob(jobId);
    if (!job) {
      logger.warn(`Job ${jobId} is missing or no longer queued — skipping`);
      return;
    }

    logger.info(`Job ${jobId} running: ${job.url}`);

    try {
      const result = job.kind === 'crawl'
        ? await this.firecrawl.crawlMarkdown(job.url, completed => this.repository.updateCrawlProgress(jobId, completed))
        : await this.firecrawl.scrapeMarkdown(job.url);
      const { markdown, title } = result;
      const key = `scrapes/${jobId}.md`;
      const stored = await this.storage.putText(key, markdown);
      const pages = (result.pages ?? [{ url: job.url, title, markdown }])
        .map(page => ({ url: page.url, title: page.title ?? page.url, markdown: page.markdown }));
      const completed = await this.repository.markCompleted(jobId, {
        pages,
        bucket: stored.bucket,
        key: stored.key,
        title,
        pageCount: result.pageCount,
        pageTotal: result.pageTotal,
        warning: result.warning,
        sizeBytes: stored.sizeBytes,
      });
      if (!completed) {
        throw new Error(`Job ${jobId} is no longer running; result was not recorded`);
      }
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
