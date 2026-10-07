import { logger } from './logger';
import { FirecrawlClient } from './firecrawl/firecrawl.client';
import { R2Storage } from './storage/r2.storage';
import { JobsRepository, SearchDocument } from './jobs/repository';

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
        ? await this.firecrawl.crawlMarkdown(job.url, (completed, total) => this.repository.updateCrawlProgress(jobId, completed, total))
        : await this.firecrawl.scrapeMarkdown(job.url);
      const { markdown, title } = result;
      const key = `scrapes/${jobId}.md`;
      const stored = await this.storage.putText(key, markdown);
      const documents: SearchDocument[] = [];
      if (job.ownerId) {
        const pages = result.pages ?? [{ url: job.url, title, markdown }];
        for (const [index, page] of pages.entries()) {
          const documentKey = `documents/${job.ownerId}/${jobId}/${index + 1}.md`;
          await this.storage.putText(documentKey, page.markdown, undefined, {
            owner_id: job.ownerId, job_id: jobId,
          });
          documents.push({ key: documentKey, url: page.url, title: page.title ?? page.url });
        }
      }
      const completed = await this.repository.markCompleted(jobId, {
        documents,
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
