import { SCRAPE_TIMEOUT_MS } from '../jobs/policy';

export interface FirecrawlClientOptions {
  baseUrl: string;
  apiKey: string;
}

export interface ScrapeResult {
  markdown: string;
  title?: string;
}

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

/**
 * Thin client for the self-hosted Firecrawl API (helm release in the same
 * namespace). Uses the platform fetch — no extra SDK dependency. Used by
 * the worker entrypoint only.
 */
export class FirecrawlClient {
  constructor(private readonly options: FirecrawlClientOptions) {}

  async scrapeMarkdown(url: string): Promise<ScrapeResult> {
    const { baseUrl, apiKey } = this.options;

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
      throw new Error(`Firecrawl is unreachable at ${baseUrl}: ${reason}`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Firecrawl scrape failed with status ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`,
      );
    }

    const body = (await response.json().catch(() => null)) as FirecrawlScrapeResponse | null;
    if (!body?.success || typeof body.data?.markdown !== 'string') {
      const reason = body?.error ?? 'response did not contain markdown';
      throw new Error(`Firecrawl could not scrape ${url}: ${reason}`);
    }

    return { markdown: body.data.markdown, title: body.data.metadata?.title };
  }
}
