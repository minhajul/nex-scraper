import { SCRAPE_RENDER_WAIT_MS, SCRAPE_TIMEOUT_MS } from '../jobs/policy';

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
  code?: string;
  data?: {
    markdown?: string;
    metadata?: {
      title?: string;
      sourceURL?: string;
    };
  };
}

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
        body: JSON.stringify({ url, formats: ['markdown'], waitFor: SCRAPE_RENDER_WAIT_MS }),
        signal: AbortSignal.timeout(SCRAPE_TIMEOUT_MS),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Firecrawl is unreachable at ${baseUrl}: ${reason}`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      let reason = detail.slice(0, 1_000);
      try {
        const error = JSON.parse(detail) as FirecrawlScrapeResponse;
        if (typeof error.error === 'string') {
          reason = `${typeof error.code === 'string' ? `${error.code}: ` : ''}${error.error}`.slice(0, 1_000);
        }
      } catch {}
      throw new Error(
        `Firecrawl scrape failed with status ${response.status}${reason ? `: ${reason}` : ''}`,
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
