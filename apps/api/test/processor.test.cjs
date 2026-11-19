const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ScrapeProcessor } = require('../dist/processor');

function fixture() {
  const rows = new Map(['first', 'second'].map(id => [id, { id, url: 'https://example.com/', status: 'queued' }]));
  const completions = [];
  let scrapes = 0;
  const repository = {
    async claimJob(id) {
      const row = rows.get(id);
      if (!row || row.status !== 'queued') return null;
      row.status = 'running';
      return row;
    },
    async markCompleted(id, result) {
      const row = rows.get(id);
      if (row.status !== 'running') return false;
      Object.assign(row, result, { status: 'completed' });
      completions.push(id);
      return true;
    },
    async markFailed(id, error) {
      const row = rows.get(id);
      if (row.status !== 'running') return false;
      Object.assign(row, { status: 'failed', error });
      return true;
    },
  };
  const firecrawl = { async scrapeMarkdown() { scrapes++; return { markdown: '# Result' }; } };
  return { rows, completions, repository, firecrawl, get scrapes() { return scrapes; },
    processor: new ScrapeProcessor(repository, firecrawl) };
}

test('same URL uses distinct job keys and completed deliveries are skipped', async () => {
  const f = fixture();
  await Promise.all([f.processor.process('first'), f.processor.process('second')]);
  await f.processor.process('first');
  assert.deepEqual(f.completions.sort(), ['first', 'second']);
  assert.equal(f.rows.get('first').markdown, '# Result');
  assert.equal(f.scrapes, 2);
});

test('concurrent delivery of the same job only processes one claim', async () => {
  const f = fixture();
  await Promise.all([f.processor.process('first'), f.processor.process('first')]);
  assert.equal(f.scrapes, 1);
  assert.equal(f.completions.length, 1);
});

test('failed jobs are terminal and do not scrape again', async () => {
  const f = fixture();
  f.repository.markCompleted = async () => { throw new Error('database unavailable'); };
  await assert.rejects(f.processor.process('first'), /database unavailable/);
  assert.equal(f.rows.get('first').status, 'failed');
  await f.processor.process('first');
  assert.equal(f.scrapes, 1);
});

test('a late completion cannot overwrite a job already failed by recovery', async () => {
  const f = fixture();
  f.firecrawl.scrapeMarkdown = async () => {
    Object.assign(f.rows.get('first'), { status: 'failed', error: 'interrupted' });
    return { markdown: '# Late' };
  };
  await assert.rejects(f.processor.process('first'), /no longer running/);
  assert.equal(f.rows.get('first').error, 'interrupted');
});

test('website jobs record progress and save combined content with page details', async () => {
  const f = fixture();
  f.rows.get('first').kind = 'crawl';
  f.repository.updateCrawlProgress = async (id, completed) => {
    assert.equal(id, 'first'); assert.equal(completed, 2);
  };
  f.firecrawl.crawlMarkdown = async (url, progress) => {
    await progress(2);
    return {markdown:'# Page one\n\n---\n\n# Page two',title:'Website',pageCount:2,pageTotal:3,warning:'One page failed'};
  };
  await f.processor.process('first');
  assert.equal(f.scrapes,0);
  assert.equal(f.rows.get('first').pageCount,2);
  assert.equal(f.rows.get('first').warning,'One page failed');
  assert.equal(f.rows.get('first').markdown,'# Page one\n\n---\n\n# Page two');
});

test('crawl pages are passed to the repository to store for search', async () => {
  const f = fixture();
  Object.assign(f.rows.get('first'), { kind: 'crawl', ownerId: 'alice' });
  f.firecrawl.crawlMarkdown = async () => ({ markdown: 'Combined', pages: [
    { url: 'https://example.com/', title: 'Home', markdown: 'Home content' },
    { url: 'https://example.com/about', markdown: 'About content' },
  ] });
  await f.processor.process('first');
  assert.equal(f.rows.get('first').markdown, 'Combined');
  assert.deepEqual(f.rows.get('first').pages, [
    { url: 'https://example.com/', title: 'Home', markdown: 'Home content' },
    { url: 'https://example.com/about', title: 'https://example.com/about', markdown: 'About content' },
  ]);
});

test('a single-page scrape is stored as one page', async () => {
  const f = fixture();
  f.rows.get('first').ownerId = 'alice';
  await f.processor.process('first');
  assert.deepEqual(f.rows.get('first').pages, [{ url: 'https://example.com/', title: 'https://example.com/', markdown: '# Result' }]);
});

