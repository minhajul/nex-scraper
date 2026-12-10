import { logger } from './logger';
import { FirecrawlClient, ScrapeResult } from './firecrawl/firecrawl.client';
import { JobsRepository, ScrapeJobRow } from './jobs/repository';
import { jobMarkdown } from './jobs/content';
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

  /** Markdown of an uploaded file: text as-is, documents through the converter. */
  private async convertUpload(job: ScrapeJobRow): Promise<ScrapeResult> {
    if (!this.uploads) throw new Error('File conversion is not set up for this worker');
    if (!job.fileKey || !job.fileName || !job.fileType) throw new Error('The uploaded file is missing');
    const fileName = job.fileName;
    let markdown: string;
    let converted: ScrapeResult | undefined;
    if (job.fileType.startsWith('text/')) {
      markdown = await this.uploads.storage.getText(job.fileKey);
      if (!markdown.trim()) throw new Error(`${fileName} has no text`);
    } else {
      const url = await this.uploads.storage.signedGetUrl(job.fileKey);
      try {
        converted = await this.uploads.converter.scrapeMarkdown(url);
      } catch (error) {
        // Errors mention the URL; show the file name instead of the signed link.
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(reason.split(url).join(fileName));
      }
      markdown = converted.pages.map(page => page.markdown).join('\n\n');
    }
    const title = converted?.title?.trim() || fileName;
    return { title, warning: converted?.warning, pages: [{ url: fileName, title, markdown }] };
  }

  /**
   * Claims the oldest queued job and runs it to completion or failure.
   * Returns false when no job was queued. A job's own failure is recorded on it and
   * logged here; only errors claiming a job (such as a database outage) are thrown.
   */
  async processNext(): Promise<boolean> {
    const job = await this.repository.claimNextJob();
    if (!job) return false;
    const jobId = job.id;
    logger.info(`Job ${jobId} running: ${job.url}`);

    try {
      const result = job.kind === 'crawl'
        ? await this.firecrawl.crawlMarkdown(job.url, completed => this.repository.updateCrawlProgress(jobId, completed))
        : job.kind === 'upload'
          ? await this.convertUpload(job)
          : await this.firecrawl.scrapeMarkdown(job.url);
      const pages = result.pages
        .map(page => ({ url: page.url, title: page.title ?? page.url, markdown: page.markdown }));
      const sizeBytes = Buffer.byteLength(jobMarkdown(job.kind, pages), 'utf8');
      const completed = await this.repository.markCompleted(jobId, {
        pages,
        sizeBytes,
        title: result.title,
        pageCount: result.pageCount,
        pageTotal: result.pageTotal,
        warning: result.warning,
      });
      if (!completed) {
        throw new Error(`Job ${jobId} is no longer running; result was not recorded`);
      }
      logger.info(
        `Job ${jobId} completed (${sizeBytes} bytes, ${pages.length} page(s))`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.repository.markFailed(jobId, reason).catch((saveError: unknown) =>
        logger.error(`Job ${jobId}: could not record the failure: ${saveError instanceof Error ? saveError.message : String(saveError)}`),
      );
      logger.error(`Job ${jobId} failed: ${reason}`);
    }
    return true;
  }
}
