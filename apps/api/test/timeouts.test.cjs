const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { FirecrawlClient } = require('../dist/firecrawl/firecrawl.client');
const { R2Storage } = require('../dist/storage/r2.storage');
const { SCRAPE_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } = require('../dist/jobs/policy');

async function hangingServer(t, onRequest) {
  const server = http.createServer(onRequest);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

function shortenBudget(t, expected) {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', ms => {
    assert.equal(ms, expected);
    return timeout(100);
  });
}

test('Firecrawl aborts an unresponsive server within its scrape budget', async t => {
  const baseUrl = await hangingServer(t, () => {});
  shortenBudget(t, SCRAPE_TIMEOUT_MS);
  await assert.rejects(new FirecrawlClient({ baseUrl, apiKey: 'test' }).scrapeMarkdown('https://example.com/'),
    /Firecrawl is unreachable/);
});

test('Firecrawl budget covers response body consumption too', async t => {
  const baseUrl = await hangingServer(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"success":true,"data":');
  });
  shortenBudget(t, SCRAPE_TIMEOUT_MS);
  await assert.rejects(new FirecrawlClient({ baseUrl, apiKey: 'test' }).scrapeMarkdown('https://example.com/'),
    /Firecrawl could not scrape/);
});

test('R2 aborts an unresponsive upload instead of waiting indefinitely', async t => {
  const endpoint = await hangingServer(t, () => {});
  shortenBudget(t, UPLOAD_TIMEOUT_MS);
  const storage = new R2Storage({ endpoint, accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' });
  await assert.rejects(storage.putText('scrapes/test.md', '# Test'), /Object storage upload failed:.*abort/i);
});

test('R2 does not automatically retry a rejected upload', async t => {
  let requests = 0;
  const endpoint = await hangingServer(t, (_req, res) => {
    requests++;
    res.writeHead(503, { 'content-type': 'application/xml' });
    res.end('<Error><Code>ServiceUnavailable</Code><Message>Unavailable</Message></Error>');
  });
  const storage = new R2Storage({ endpoint, accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' });
  await assert.rejects(storage.putText('scrapes/test.md', '# Test'), /Object storage upload failed/);
  assert.equal(requests, 1);
});

test('object storage read budget also aborts a stalled response body', async t => {
  const endpoint = await hangingServer(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/markdown' });
    res.write('# Partial');
  });
  shortenBudget(t, UPLOAD_TIMEOUT_MS);
  const storage = new R2Storage({ endpoint, accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' });
  t.after(() => storage.close());
  await assert.rejects(storage.getText('test', 'scrapes/test.md'), /abort/i);
});

test('Firecrawl requests v2 markdown and passes page warnings through', async t => {
  const endpoint = await hangingServer(t, (req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      assert.equal(req.url, '/v2/scrape');
      assert.equal(req.headers.authorization, 'Bearer test');
      assert.deepEqual(JSON.parse(body), { url: 'https://example.com/', formats: ['markdown'] });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: { markdown: '# Shell', warning: 'This page builds its content with JavaScript.', metadata: { title: 'App' } } }));
    });
  });
  assert.deepEqual(await new FirecrawlClient({ baseUrl: endpoint, apiKey: 'test' }).scrapeMarkdown('https://example.com/'),
    { markdown: '# Shell', title: 'App', warning: 'This page builds its content with JavaScript.',
      pages: [{ url: 'https://example.com/', markdown: '# Shell', title: 'App' }] });
});

test('Firecrawl errors preserve the provider code and readable message', async t => {
  const reason = 'All scraping engines failed. ' + 'Page content was not available. '.repeat(12);
  const endpoint = await hangingServer(t, (_req, res) => {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ success: false, code: 'SCRAPE_ALL_ENGINES_FAILED', error: reason }));
  });
  await assert.rejects(new FirecrawlClient({ baseUrl: endpoint, apiKey: 'test' }).scrapeMarkdown('https://example.com/'),
    error => error.message === `Firecrawl scrape failed with status 500: SCRAPE_ALL_ENGINES_FAILED: ${reason}`);
});

test('Firecrawl rejects pages that returned an HTTP error', async t => {
  const endpoint = await hangingServer(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { markdown: '# Not Found', metadata: { title: 'Not Found', statusCode: 404 } } }));
  });
  await assert.rejects(new FirecrawlClient({ baseUrl: endpoint }).scrapeMarkdown('https://example.com/missing'),
    error => error.message === 'Firecrawl could not scrape https://example.com/missing: the page returned HTTP 404');
});
