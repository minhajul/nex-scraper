import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FirecrawlService } from './firecrawl.service';
import { R2StorageService, StoredObject } from './r2-storage.service';

export interface ScrapeResult {
  success: boolean;
  url: string;
  title?: string;
  bucket: string;
  key: string;
  sizeBytes: number;
  scrapedAt: string;
}

/**
 * Scrapes a page via Firecrawl and persists the raw markdown to R2 under a
 * sortable, collision-free key:
 *
 *   scrapes/<yyyy-mm-dd>/<hostname>-<sha1(url)[:8]>-<hhmmss>.md
 */
@Injectable()
export class ScrapeService {
  private readonly logger = new Logger(ScrapeService.name);

  constructor(
    private readonly firecrawl: FirecrawlService,
    private readonly r2: R2StorageService,
  ) {}

  async scrapeAndStore(url: string): Promise<ScrapeResult> {
    const { markdown, title } = await this.firecrawl.scrapeMarkdown(url);
    const key = this.buildStorageKey(url);
    const stored = await this.r2.putText(key, markdown);

    this.logger.log(`Stored scrape of ${url} as ${stored.bucket}/${stored.key} (${stored.sizeBytes} bytes)`);
    return {
      success: true,
      url,
      title,
      bucket: stored.bucket,
      key: stored.key,
      sizeBytes: stored.sizeBytes,
      scrapedAt: new Date().toISOString(),
    };
  }

  private buildStorageKey(url: string): string {
    const { hostname } = new URL(url);
    const host = hostname.replace(/[^a-z0-9.-]/gi, '-');
    const hash = createHash('sha1').update(url).digest('hex').slice(0, 8);
    const now = new Date().toISOString();
    const day = now.slice(0, 10);
    const time = now.slice(11, 19).replace(/:/g, '');
    return `scrapes/${day}/${host}-${hash}-${time}.md`;
  }
}
