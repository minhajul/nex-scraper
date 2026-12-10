import { CRAWL_PAGE_LIMIT, CRAWL_TIMEOUT_MS, SCRAPE_TIMEOUT_MS } from '../jobs/policy';
import { errorMessage } from '../logger';

/** The crawl budget in minutes, as messages to the user give it. */
const CRAWL_MINUTES = Math.round(CRAWL_TIMEOUT_MS / 60_000);

// Client for the Firecrawl v2 API as served by Firecrawl Local
// (https://docs.firecrawl.dev/quickstarts/firecrawl-local), which runs as a
// sidecar of the worker. JavaScript rendering is decided by Firecrawl Local:
// with FIRECRAWL_LOCAL_BROWSER=auto it renders only when Chrome is installed
// and a page needs it, and otherwise returns the plain fetch with a warning.

export interface FirecrawlClientOptions {
  baseUrl: string;
  /** Only needed when Firecrawl Local is started with --token. */
  apiKey?: string;
}

export interface ScrapePage {
  url: string;
  title?: string;
  markdown: string;
}

/** One page for a single scrape or a converted file; up to CRAWL_PAGE_LIMIT for a crawl. */
export interface ScrapeResult {
  pages: ScrapePage[];
  title?: string;
  /** For a crawl: the pages it attempted, readable or not. */
  pageTotal?: number;
  warning?: string;
}

interface FirecrawlDocument {
  markdown?: string;
  warning?: string;
  metadata?: { title?: string; sourceURL?: string; statusCode?: number; error?: string };
}

/** Shape of every Firecrawl v2 response used here; `data` is one document or a list. */
interface FirecrawlResponse<T> {
  success?: boolean;
  error?: string;
  code?: string;
  id?: string;
  status?: string;
  data?: T;
  errors?: unknown[];
}

export class FirecrawlClient {
  constructor(private readonly options: FirecrawlClientOptions) {}

  private headers(json: boolean): Record<string, string> {
    return {
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
    };
  }

  async scrapeMarkdown(url: string): Promise<ScrapeResult> {
    const { baseUrl } = this.options;

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v2/scrape`, {
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ url, formats: ['markdown'] }),
        signal: AbortSignal.timeout(SCRAPE_TIMEOUT_MS),
      });
    } catch (error) {
      const reason = errorMessage(error);
      throw new Error(`Firecrawl is unreachable at ${baseUrl}: ${reason}`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      let reason = detail.slice(0, 1_000);
      try {
        const error = JSON.parse(detail) as FirecrawlResponse<FirecrawlDocument>;
        if (typeof error.error === 'string') {
          reason = `${typeof error.code === 'string' ? `${error.code}: ` : ''}${error.error}`.slice(0, 1_000);
        }
      } catch {}
      throw new Error(`Firecrawl scrape failed with status ${response.status}${reason ? `: ${reason}` : ''}`);
    }

    const body = (await response.json().catch(() => null)) as FirecrawlResponse<FirecrawlDocument> | null;
    if (!body?.success || typeof body.data?.markdown !== 'string') {
      const reason = body?.error ?? 'response did not contain markdown';
      throw new Error(`Firecrawl could not scrape ${url}: ${reason}`);
    }

    const { markdown, metadata, warning } = body.data;
    const pageError = pageFailure(metadata);
    if (pageError) throw new Error(`Firecrawl could not scrape ${url}: ${pageError}`);
    if (!markdown.trim()) {
      // e.g. a page that builds its content with JavaScript while Chrome is off.
      throw new Error(
        `Firecrawl found no readable text on ${url}${typeof warning === 'string' && warning ? `: ${warning}` : ''}`,
      );
    }
    return {
      title: metadata?.title,
      pages: [{ url, markdown, title: metadata?.title }],
      warning: typeof warning === 'string' && warning ? warning : undefined,
    };
  }

  async crawlMarkdown(url: string, onProgress: (completed: number) => Promise<void>): Promise<ScrapeResult> {
    const signal = AbortSignal.timeout(CRAWL_TIMEOUT_MS);
    const host = new URL(url).hostname;
    let crawlId: string | undefined;
    const request = async (
      path: string,
      method = 'GET',
      body?: unknown,
    ): Promise<FirecrawlResponse<FirecrawlDocument[]>> => {
      const response = await fetch(`${this.options.baseUrl}${path}`, {
        method,
        headers: this.headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
      const data = (await response.json()) as FirecrawlResponse<FirecrawlDocument[]>;
      if (!response.ok || data.success === false)
        throw new Error(`Firecrawl crawl failed: ${data.error ?? response.status}`);
      return data;
    };
    // The pages of the last status poll, kept for a crawl that runs out of time.
    let latest: { found: ReturnType<typeof readablePages>; errors: unknown[] | undefined } | undefined;
    try {
      const started = await request('/v2/crawl', 'POST', {
        url,
        limit: CRAWL_PAGE_LIMIT,
        crawlEntireDomain: true,
        allowExternalLinks: false,
        allowSubdomains: false,
        maxConcurrency: 1,
        scrapeOptions: { formats: ['markdown'] },
      });
      if (typeof started.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(started.id))
        throw new Error('Firecrawl did not return a crawl ID');
      crawlId = started.id;
      const path = `/v2/crawl/${crawlId}`;
      while (true) {
        signal.throwIfAborted();
        const status = await request(path);
        // Firecrawl Local only knows the pages found so far, not the final
        // total, which is recorded when the crawl completes.
        const found = readablePages(host, Array.isArray(status.data) ? status.data : []);
        latest = { found, errors: status.errors };
        await onProgress(found.pages.size);
        if (status.status === 'failed' || status.status === 'cancelled') {
          throw new Error(
            `Firecrawl crawl ${status.status}: ${status.error ?? firstError(status.errors) ?? 'No result available'}`,
          );
        }
        if (status.status === 'completed') return collectPages(host, found, status.errors);
        if (status.status !== 'scraping') throw new Error('Unexpected Firecrawl crawl status');
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
          }, 2_000);
          const abort = () => {
            clearTimeout(timer);
            reject(signal.reason);
          };
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
        });
      }
    } catch (error) {
      if (crawlId) {
        await fetch(`${this.options.baseUrl}/v2/crawl/${crawlId}`, {
          method: 'DELETE',
          headers: this.headers(false),
          signal: AbortSignal.timeout(5_000),
        }).catch(() => {});
      }
      if (!signal.aborted) throw error;
      // Out of time: keep the pages collected so far, if any were readable.
      if (latest?.found.pages.size) return collectPages(host, latest.found, latest.errors, true);
      throw new Error(`Website crawl exceeded its ${CRAWL_MINUTES}-minute time budget`);
    }
  }
}

function firstError(errors: unknown[] | undefined): string | undefined {
  const first = Array.isArray(errors) ? errors[0] : undefined;
  if (first && typeof first === 'object' && typeof (first as { error?: unknown }).error === 'string') {
    return (first as { error: string }).error;
  }
  return undefined;
}

/** Query parameters that only track visits and never change the page. */
const TRACKING_PARAM = /^(utm_.+|gclid|fbclid|msclkid|yclid|mc_cid|mc_eid|_ga|_gl|ref|ref_src)$/i;

/**
 * A page's URL without its fragment and tracking parameters. Other query
 * parameters stay: `?id=1` and `?id=2` are different pages.
 */
function pageKey(url: URL): string {
  const key = new URL(url);
  key.hash = '';
  for (const name of [...key.searchParams.keys()]) {
    if (TRACKING_PARAM.test(name)) key.searchParams.delete(name);
  }
  return key.href;
}

/** Why a scraped page is unusable (HTTP error or provider error), if it is. */
function pageFailure(metadata: FirecrawlDocument['metadata']): string | undefined {
  if (typeof metadata?.error === 'string' && metadata.error) return metadata.error;
  const code = metadata?.statusCode;
  if (typeof code === 'number' && (code < 200 || code >= 400)) return `the page returned HTTP ${code}`;
  return undefined;
}

/**
 * Same-website pages of a crawl, keyed by URL without fragment or tracking
 * parameters (see pageKey), so tracking variants of one page count once. `attempted` holds every
 * same-website URL the crawler returned, readable or not.
 */
function readablePages(host: string, documents: FirecrawlDocument[]) {
  const pages = new Map<string, { title: string; markdown: string }>();
  const attempted = new Set<string>();
  const warnings = new Set<string>();
  for (const document of documents) {
    const source = document.metadata?.sourceURL;
    if (typeof source !== 'string') continue;
    let sourceUrl: URL;
    try {
      sourceUrl = new URL(source);
    } catch {
      continue;
    }
    if (
      !['http:', 'https:'].includes(sourceUrl.protocol) ||
      sourceUrl.hostname !== host ||
      sourceUrl.username ||
      sourceUrl.password
    )
      continue;
    const key = pageKey(sourceUrl);
    attempted.add(key);
    if (pages.has(key) || pages.size >= CRAWL_PAGE_LIMIT) continue;
    if (typeof document.markdown !== 'string' || !document.markdown.trim() || pageFailure(document.metadata)) continue;
    pages.set(key, {
      title: typeof document.metadata?.title === 'string' ? document.metadata.title : key,
      markdown: document.markdown,
    });
    if (typeof document.warning === 'string' && document.warning) warnings.add(document.warning);
  }
  return { pages, attempted, warnings };
}

function collectPages(
  host: string,
  found: ReturnType<typeof readablePages>,
  errors: unknown[] | undefined,
  /** The crawl ran out of time: these are the pages it collected before then. */
  stopped = false,
): ScrapeResult {
  const { pages, attempted, warnings: pageWarnings } = found;
  if (!pages.size) {
    const reason = firstError(errors);
    throw new Error(`The website crawl returned no readable pages${reason ? `: ${reason}` : ''}`);
  }

  const warnings: string[] = [];
  if (stopped) {
    warnings.push(`Stopped at the ${CRAWL_MINUTES}-minute limit after ${pages.size} of ${CRAWL_PAGE_LIMIT} pages.`);
  }
  // Failed pages Firecrawl also returned as documents are already in `attempted`.
  const failedPages = (Array.isArray(errors) ? errors : []).filter((error) => {
    const url = error && typeof error === 'object' ? (error as { url?: unknown }).url : undefined;
    if (typeof url !== 'string') return true;
    try {
      return !attempted.has(pageKey(new URL(url)));
    } catch {
      return true;
    }
  }).length;
  if (failedPages) warnings.push(`${failedPages} page(s) failed to scrape.`);
  const total = Math.max(pages.size, Math.min(CRAWL_PAGE_LIMIT, attempted.size + failedPages));
  if (pages.size < total) warnings.push(`${pages.size} of ${total} attempted pages had readable same-website content.`);
  warnings.push(...pageWarnings);
  const warning = warnings.join(' ');
  return {
    pages: [...pages].map(([url, page]) => ({ url, ...page })),
    title: `Website: ${host}`,
    pageTotal: total,
    warning: warning || undefined,
  };
}
