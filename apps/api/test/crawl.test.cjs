const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { FirecrawlClient } = require('../dist/firecrawl/firecrawl.client');

async function fixture(t, handler, apiKey) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const result = await handler(
      req.method,
      req.url,
      chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined,
      req.headers,
    );
    res.writeHead(result.code || 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return new FirecrawlClient({ baseUrl: `http://127.0.0.1:${server.address().port}`, apiKey });
}
const page = (url, markdown = '# Content') => ({
  markdown,
  metadata: { sourceURL: url, title: 'Page', statusCode: 200 },
});

test('website crawl enforces scope and filters unreadable, external and duplicate pages', async (t) => {
  const progress = [];
  let headers;
  const client = await fixture(t, async (method, path, body, reqHeaders) => {
    headers = reqHeaders;
    if (path === '/v2/crawl') {
      assert.equal(method, 'POST');
      assert.deepEqual(body, {
        url: 'https://example.com/',
        limit: 25,
        crawlEntireDomain: true,
        allowExternalLinks: false,
        allowSubdomains: false,
        maxConcurrency: 1,
        scrapeOptions: { formats: ['markdown'] },
      });
      return { body: { success: true, id: 'crawl-test' } };
    }
    assert.equal(path, '/v2/crawl/crawl-test');
    if (progress.length === 0)
      return { body: { status: 'scraping', completed: 1, total: 1, data: [page('https://example.com/a')] } };
    return {
      body: {
        status: 'completed',
        completed: 6,
        total: 6,
        errors: [{ url: 'https://example.com/failed', error: 'timeout' }],
        data: [
          page('https://example.com/a'),
          { ...page('https://example.com/b'), warning: 'This page builds its content with JavaScript.' },
          page('https://outside.example/c'),
          page('https://example.com/empty', ''),
          page('https://example.com/a#fragment'),
          page('https://example.com/a?utm_source=news&utm_medium=email'),
          page('https://example.com/view?id=2'),
        ],
      },
    };
  });
  const result = await client.crawlMarkdown('https://example.com/', async (count) => {
    progress.push(count);
  });
  assert.deepEqual(progress, [1, 3]);
  assert.equal(result.pages.length, 3);
  assert.equal(result.pageTotal, 5);
  assert.equal(headers.authorization, undefined);
  // External pages and tracking variants are dropped; real query parameters identify different pages and are kept.
  assert.deepEqual(
    result.pages.map((p) => p.url),
    ['https://example.com/a', 'https://example.com/b', 'https://example.com/view?id=2'],
  );
  assert.match(result.warning, /1 page\(s\) failed/);
  assert.match(result.warning, /builds its content with JavaScript/);
  assert.match(result.warning, /3 of 5 attempted pages/);
});

test('crawl errors cancel the provider job and do not accept empty results', async (t) => {
  let cancelled = false;
  const client = await fixture(t, async (method, path) => {
    if (method === 'POST') return { body: { id: 'empty-crawl' } };
    if (method === 'DELETE') {
      assert.equal(path, '/v2/crawl/empty-crawl');
      cancelled = true;
      return { body: { success: true } };
    }
    return {
      body: {
        status: 'completed',
        total: 0,
        completed: 0,
        data: [],
        errors: [{ url: 'https://example.com/', error: 'dns error' }],
      },
    };
  });
  await assert.rejects(
    client.crawlMarkdown('https://example.com/', async () => {}),
    /no readable pages: dns error/,
  );
  assert.equal(cancelled, true);
});

test('crawl sends the configured token', async (t) => {
  let authorization;
  const client = await fixture(
    t,
    async (method, _path, _body, headers) => {
      authorization = headers.authorization;
      return {
        body: method === 'POST' ? { id: 'token-crawl' } : { status: 'completed', data: [page('https://example.com/')] },
      };
    },
    'secret-token',
  );
  await client.crawlMarkdown('https://example.com/', async () => {});
  assert.equal(authorization, 'Bearer secret-token');
});

test('crawl reports failures and cancellation rather than returning success', async (t) => {
  const client = await fixture(t, async (method) => ({
    body:
      method === 'POST'
        ? { id: 'failed-crawl' }
        : method === 'DELETE'
          ? { success: true }
          : { status: 'failed', errors: [{ error: 'provider failed', code: 'CRAWL_FAILED' }] },
  }));
  await assert.rejects(
    client.crawlMarkdown('https://example.com/', async () => {}),
    /Firecrawl crawl failed: provider failed/,
  );
});

test('crawl request deadline bounds stalled provider requests and cancels the crawl', async (t) => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (ms) => timeout(ms === 600000 ? 100 : ms));
  let cancelled = false;
  const client = await fixture(t, async (method) => {
    if (method === 'POST') return { body: { id: 'slow-crawl' } };
    if (method === 'DELETE') {
      cancelled = true;
      return { body: { success: true } };
    }
    return { body: { status: 'scraping', completed: 0, total: 1, data: [] } };
  });
  await assert.rejects(
    client.crawlMarkdown('https://example.com/', async () => {}),
    /10-minute time budget/,
  );
  assert.equal(cancelled, true);
});

test('a failed page reported both as a document and as an error is counted once', async (t) => {
  const client = await fixture(t, async (method, _path) => {
    if (method === 'POST') return { body: { id: 'dup-crawl' } };
    return {
      body: {
        status: 'completed',
        errors: [{ url: 'https://example.com/broken', error: '500' }],
        data: [
          page('https://example.com/a'),
          { markdown: '', metadata: { sourceURL: 'https://example.com/broken', statusCode: 500 } },
        ],
      },
    };
  });
  const result = await client.crawlMarkdown('https://example.com/', async () => {});
  assert.equal(result.pageTotal, 2);
  assert.equal(result.warning, '1 of 2 attempted pages had readable same-website content.');
});

test('a crawl that runs out of time keeps the pages it collected and cancels the provider crawl', async (t) => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (ms) => timeout(ms === 600000 ? 300 : ms));
  let cancelled = false;
  const progress = [];
  const client = await fixture(t, async (method, path) => {
    if (method === 'POST') return { body: { id: 'slow-site' } };
    if (method === 'DELETE') {
      assert.equal(path, '/v2/crawl/slow-site');
      cancelled = true;
      return { body: { success: true } };
    }
    // Still scraping when the budget runs out, as with a robots Crawl-delay.
    return {
      body: {
        status: 'scraping',
        data: [
          page('https://example.com/'),
          page('https://example.com/about'),
          { markdown: '', metadata: { sourceURL: 'https://example.com/broken', statusCode: 500 } },
        ],
      },
    };
  });
  const result = await client.crawlMarkdown('https://example.com/', async (count) => {
    progress.push(count);
  });
  assert.equal(cancelled, true);
  assert.deepEqual(progress, [2]);
  assert.deepEqual(
    result.pages.map((p) => p.url),
    ['https://example.com/', 'https://example.com/about'],
  );
  assert.equal(result.title, 'Website: example.com');
  // The total is what the crawl attempted, readable or not.
  assert.equal(result.pageTotal, 3);
  assert.equal(
    result.warning,
    'Stopped at the 10-minute limit after 2 of 25 pages. 2 of 3 attempted pages had readable same-website content.',
  );
});

test('a crawl that runs out of time with no readable pages still fails', async (t) => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (ms) => timeout(ms === 600000 ? 300 : ms));
  let cancelled = false;
  const client = await fixture(t, async (method) => {
    if (method === 'POST') return { body: { id: 'unreadable-site' } };
    if (method === 'DELETE') {
      cancelled = true;
      return { body: { success: true } };
    }
    return { body: { status: 'scraping', data: [page('https://example.com/', '   ')] } };
  });
  await assert.rejects(
    client.crawlMarkdown('https://example.com/', async () => {}),
    /10-minute time budget/,
  );
  assert.equal(cancelled, true);
});
