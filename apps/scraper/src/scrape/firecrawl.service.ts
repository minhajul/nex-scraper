import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpException, HttpStatus } from '@nestjs/common';

interface FirecrawlScrapeResponse {
  success: boolean;
  error?: string;
  data?: {
    markdown?: string;
    metadata?: {
      title?: string;
      sourceURL?: string;
    };
  };
}

const SCRAPE_TIMEOUT_MS = 90_000;

/**
 * Thin client for the self-hosted Firecrawl API (helm release in the same
 * namespace). Uses the platform fetch — no extra SDK dependency.
 */
@Injectable()
export class FirecrawlService {
  private readonly logger = new Logger(FirecrawlService.name);

  constructor(private readonly config: ConfigService) {}

  async scrapeMarkdown(url: string): Promise<{ markdown: string; title?: string }> {
    const baseUrl = this.config.getOrThrow<string>('FIRECRAWL_API_URL');
    const apiKey = this.config.getOrThrow<string>('FIRECRAWL_API_KEY');

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1/scrape`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ url, formats: ['markdown'] }),
        signal: AbortSignal.timeout(SCRAPE_TIMEOUT_MS),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`Firecrawl request to ${baseUrl} failed: ${reason}`);
      throw new HttpException(
        `Firecrawl is unreachable at ${baseUrl}: ${reason}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`Firecrawl returned ${response.status}: ${detail.slice(0, 500)}`);
      throw new HttpException(
        `Firecrawl scrape failed with status ${response.status}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    const body = (await response.json().catch(() => null)) as FirecrawlScrapeResponse | null;
    if (!body?.success || typeof body.data?.markdown !== 'string') {
      const reason = body?.error ?? 'response did not contain markdown';
      throw new HttpException(
        `Firecrawl could not scrape ${url}: ${reason}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    return { markdown: body.data.markdown, title: body.data.metadata?.title };
  }
}
