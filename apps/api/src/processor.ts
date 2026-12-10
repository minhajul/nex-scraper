import { FirecrawlClient, ScrapeResult } from './firecrawl/firecrawl.client';
import { jobMarkdown } from './jobs/content';
import { JobsRepository, ScrapeJobRow } from './jobs/repository';
import { errorMessage, logger } from './logger';
import { StorageClient } from './storage/storage.client';

/** What converting uploads needs: the stored files and a Firecrawl Local allowed to fetch them. */
export interface UploadConversion {
  storage: Pick<StorageClient, 'getText' | 'signedGetUrl'>;
  converter: Pick<FirecrawlClient, 'scrapeMarkdown'>;
}

export class ScrapeProcessor {
  constructor(
    private readonly repository: JobsRepository,
    private readonly firecrawl: FirecrawlClient,
    private readonly uploads?: UploadConversion,
  ) {}

  /** An uploaded file as one page under its file name: text as-is, documents through the converter. */
  private async convertUpload(job: ScrapeJobRow): Promise<ScrapeResult> {
    if (!this.uploads) throw new Error('File conversion is not set up for this worker');
    if (!job.fileKey || !job.fileName || !job.fileType) throw new Error('The uploaded file is missing');
    const fileName = job.fileName;
    if (job.fileType.startsWith('text/')) {
      const markdown = await this.uploads.storage.getText(job.fileKey);
      if (!markdown.trim()) throw new Error(`${fileName} has no text`);
      return { title: fileName, pages: [{ url: fileName, title: fileName, markdown }] };
    }
    const url = await this.uploads.storage.signedGetUrl(job.fileKey);
    let converted: ScrapeResult;
    try {
      converted = await this.uploads.converter.scrapeMarkdown(url);
    } catch (error) {
      // Errors mention the URL; show the file name instead of the signed link.
      throw new Error(errorMessage(error).split(url).join(fileName));
    }
    const title = converted.title?.trim() || fileName;
    return { ...converted, title, pages: converted.pages.map((page) => ({ ...page, url: fileName, title })) };
  }

  /**
   * Claims the next queued job (see claimNextJob) and runs it to completion or failure.
   * Returns false when no job was queued. A job's own failure is recorded on it and
   * logged here; only errors claiming a job (such as a database outage) are thrown.
   */
  async processNext(): Promise<boolean> {
    const job = await this.repository.claimNextJob();
    if (!job) return false;
    const jobId = job.id;
    logger.info(`Job ${jobId} running: ${job.url}`);

    try {
      const result =
        job.kind === 'crawl'
          ? await this.firecrawl.crawlMarkdown(job.url, (completed) =>
              this.repository.updateCrawlProgress(jobId, job.attempts, completed),
            )
          : job.kind === 'upload'
            ? await this.convertUpload(job)
            : await this.firecrawl.scrapeMarkdown(job.url);
      // Empty pages have nothing to show, search or cite, and Claude rejects empty documents.
      const pages = result.pages
        .filter((page) => page.markdown.trim())
        .map((page) => ({ url: page.url, title: page.title ?? page.url, markdown: page.markdown }));
      const sizeBytes = Buffer.byteLength(jobMarkdown(job.kind, pages), 'utf8');
      const completed = await this.repository.markCompleted(jobId, job.ownerId, job.attempts, {
        pages,
        sizeBytes,
        title: result.title,
        pageTotal: result.pageTotal,
        warning: result.warning,
      });
      if (!completed) {
        throw new Error(`Job ${jobId} is no longer running; result was not recorded`);
      }
      logger.info(`Job ${jobId} completed (${sizeBytes} bytes, ${pages.length} page(s))`);
    } catch (error) {
      const reason = errorMessage(error);
      await this.repository
        .markFailed(jobId, job.attempts, reason)
        .catch((saveError: unknown) =>
          logger.error(`Job ${jobId}: could not record the failure: ${errorMessage(saveError)}`),
        );
      logger.error(`Job ${jobId} failed: ${reason}`);
    }
    return true;
  }
}
