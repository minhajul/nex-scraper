import { CRAWL_PAGE_LIMIT, CRAWL_TIMEOUT_MS, SCRAPE_RENDER_WAIT_MS, SCRAPE_TIMEOUT_MS } from '../jobs/policy';

export interface FirecrawlClientOptions {
  baseUrl: string;
  apiKey: string;
}

export interface ScrapePage {
  url: string;
  title?: string;
  markdown: string;
}

export interface ScrapeResult {
  pages?: ScrapePage[];
  markdown: string;
  title?: string;
  pageCount?: number;
  pageTotal?: number;
  warning?: string;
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

interface CrawlDocument {
  markdown?: string;
  metadata?: { title?: string; sourceURL?: string; statusCode?: number; error?: string };
}

interface CrawlResponse {
  success?: boolean;
  error?: string;
  id?: string;
  status?: string;
  completed?: number;
  total?: number;
  next?: string;
  data?: CrawlDocument[];
  errors?: unknown[];
  robotsBlocked?: unknown[];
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

    return { markdown: body.data.markdown, title: body.data.metadata?.title,
      pages: [{ url, markdown: body.data.markdown, title: body.data.metadata?.title }] };
  }

  async crawlMarkdown(url: string, onProgress: (completed: number, total: number) => Promise<void>): Promise<ScrapeResult> {
    const signal = AbortSignal.timeout(CRAWL_TIMEOUT_MS);
    const host = new URL(url).hostname;
    let crawlId: string | undefined;
    const request = async (path: string, method = 'GET', body?: unknown): Promise<CrawlResponse> => {
      const response = await fetch(`${this.options.baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.options.apiKey}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
      const data = await response.json() as CrawlResponse;
      if (!response.ok || data.success === false) throw new Error(`Firecrawl crawl failed: ${data.error ?? response.status}`);
      return data;
    };
    try {
      const started = await request('/v1/crawl', 'POST', {
        url, limit: CRAWL_PAGE_LIMIT, crawlEntireDomain: true,
        allowExternalLinks: false, allowSubdomains: false,
        ignoreQueryParameters: true, maxConcurrency: 1,
        scrapeOptions: { formats: ['markdown'], waitFor: SCRAPE_RENDER_WAIT_MS },
      });
      if (typeof started.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(started.id)) throw new Error('Firecrawl did not return a crawl ID');
      crawlId = started.id;
      const path = `/v1/crawl/${crawlId}`;
      while (true) {
        signal.throwIfAborted();
        const status = await request(path);
        await onProgress(Math.max(0, Math.min(CRAWL_PAGE_LIMIT, Number(status.completed) || 0)), Math.max(0, Math.min(CRAWL_PAGE_LIMIT, Number(status.total) || 0)));
        if (status.status === 'failed' || status.status === 'cancelled') throw new Error(`Firecrawl crawl ${status.status}: ${status.error ?? 'No result available'}`);
        if (status.status === 'completed') {
          const documents: CrawlDocument[] = [];
          let part = status;
          const cursors = new Set<string>();
          for (let batch = 0; batch < CRAWL_PAGE_LIMIT; batch++) {
            if (!Array.isArray(part.data)) throw new Error('Firecrawl crawl response did not contain pages');
            documents.push(...part.data);
            if (!part.next) break;
            const next = new URL(part.next, this.options.baseUrl);
            const skip = next.searchParams.get('skip');
            if (next.pathname !== path || !skip || !/^\d+$/.test(skip) || cursors.has(skip)) throw new Error('Invalid Firecrawl crawl pagination');
            cursors.add(skip);
            if (batch === CRAWL_PAGE_LIMIT - 1) throw new Error('Too many Firecrawl result pages');
            part = await request(`${path}?skip=${skip}`);
          }
          const pages = new Map<string, { title: string; markdown: string }>();
          for (const document of documents) {
            if (typeof document.markdown !== 'string' || !document.markdown.trim()) continue;
            const source = document.metadata?.sourceURL;
            if (typeof source !== 'string') continue;
            let sourceUrl: URL;
            try { sourceUrl = new URL(source); } catch { continue; }
            if (!['http:', 'https:'].includes(sourceUrl.protocol) || sourceUrl.hostname !== host || sourceUrl.username || sourceUrl.password) continue;
            if (document.metadata?.error || (document.metadata?.statusCode !== undefined && (document.metadata.statusCode < 200 || document.metadata.statusCode >= 400))) continue;
            sourceUrl.hash = '';
            pages.set(sourceUrl.href, { title: typeof document.metadata?.title === 'string' ? document.metadata.title : sourceUrl.href, markdown: document.markdown });
            if (pages.size >= CRAWL_PAGE_LIMIT) break;
          }
          if (!pages.size) throw new Error('The website crawl returned no readable pages');
          const warnings: string[] = [];
          let failedPages = 0;
          try {
            const failures = await request(`${path}/errors`);
            failedPages = Array.isArray(failures.errors) ? failures.errors.length : 0;
            const blocked = Array.isArray(failures.robotsBlocked) ? failures.robotsBlocked.length : 0;
            if (failedPages) warnings.push(`${failedPages} page(s) failed to scrape.`);
            if (blocked) warnings.push(`${blocked} URL(s) were blocked by robots.txt.`);
          } catch {
            warnings.push('Per-page failures could not be checked.');
          }
          const total = Math.max(pages.size, Math.min(CRAWL_PAGE_LIMIT, (Number(status.total) || 0) + failedPages));
          if (pages.size < total) warnings.push(`${pages.size} of ${total} attempted pages had readable same-website content.`);
          return {
            pages: [...pages].map(([url, page]) => ({ url, ...page })),
            title: `Website: ${host}`,
            markdown: [...pages].map(([source, page]) => `# ${page.title}\n\nSource: ${source}\n\n${page.markdown}`).join('\n\n---\n\n'),
            pageCount: pages.size, pageTotal: total,
            warning: warnings.length ? warnings.join(' ') : undefined,
          };
        }
        if (status.status !== 'scraping') throw new Error('Unexpected Firecrawl crawl status');
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 2_000);
          const abort = () => { clearTimeout(timer); reject(signal.reason); };
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
        });
      }
    } catch (error) {
      if (crawlId) {
        await fetch(`${this.options.baseUrl}/v1/crawl/${crawlId}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${this.options.apiKey}` },
          signal: AbortSignal.timeout(5_000),
        }).catch(() => {});
      }
      if (signal.aborted) throw new Error('Website crawl exceeded its 10-minute time budget');
      throw error;
    }
  }

}
