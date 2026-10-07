const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ScrapeProcessor } = require('../dist/processor');

function fixture() {
  const rows = new Map(['first', 'second'].map(id => [id, { id, url: 'https://example.com/', status: 'queued' }]));
  const uploads = [];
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
  const storage = { async putText(key, content) {
    uploads.push(key);
    return { bucket: 'test', key, sizeBytes: Buffer.byteLength(content) };
  } };
  return { rows, uploads, repository, firecrawl, storage, get scrapes() { return scrapes; },
    processor: new ScrapeProcessor(repository, firecrawl, storage) };
}

test('same URL uses distinct job keys and completed deliveries are skipped', async () => {
  const f = fixture();
  await Promise.all([f.processor.process('first'), f.processor.process('second')]);
  await f.processor.process('first');
  assert.deepEqual(f.uploads.sort(), ['scrapes/first.md', 'scrapes/second.md']);
  assert.equal(f.scrapes, 2);
});

test('concurrent delivery of the same job only processes one claim', async () => {
  const f = fixture();
  await Promise.all([f.processor.process('first'), f.processor.process('first')]);
  assert.equal(f.scrapes, 1);
  assert.equal(f.uploads.length, 1);
});

test('failed jobs are terminal and do not scrape again', async () => {
  const f = fixture();
  f.storage.putText = async () => { throw new Error('storage unavailable'); };
  await assert.rejects(f.processor.process('first'), /storage unavailable/);
  assert.equal(f.rows.get('first').status, 'failed');
  await f.processor.process('first');
  assert.equal(f.scrapes, 1);
});

test('a late completion cannot overwrite a job already failed by recovery', async () => {
  const f = fixture();
  f.storage.putText = async key => {
    Object.assign(f.rows.get('first'), { status: 'failed', error: 'interrupted' });
    return { bucket: 'test', key, sizeBytes: 8 };
  };
  await assert.rejects(f.processor.process('first'), /no longer running/);
  assert.equal(f.rows.get('first').error, 'interrupted');
});

test('website jobs record progress and save combined content with page details', async () => {
  const f = fixture();
  f.rows.get('first').kind = 'crawl';
  f.repository.updateCrawlProgress = async (id, completed, total) => {
    assert.equal(id, 'first'); assert.deepEqual([completed,total],[2,3]);
  };
  f.firecrawl.crawlMarkdown = async (url, progress) => {
    await progress(2,3);
    return {markdown:'# Page one\n\n---\n\n# Page two',title:'Website',pageCount:2,pageTotal:3,warning:'One page failed'};
  };
  await f.processor.process('first');
  assert.equal(f.scrapes,0);
  assert.equal(f.rows.get('first').pageCount,2);
  assert.equal(f.rows.get('first').warning,'One page failed');
  assert.deepEqual(f.uploads,['scrapes/first.md']);
});

test('owned crawls upload individual page documents and publish their manifest', async () => {
  const f = fixture();
  Object.assign(f.rows.get('first'), { kind: 'crawl', ownerId: 'alice' });
  f.firecrawl.crawlMarkdown = async () => ({ markdown: 'Combined', pages: [
    { url: 'https://example.com/', title: 'Home', markdown: 'Home content' },
    { url: 'https://example.com/about', title: 'About', markdown: 'About content' },
  ] });
  f.storage.putText = async (key, content, type, metadata) => {
    f.uploads.push(key);
    if (key.startsWith('documents/')) assert.deepEqual(metadata, { owner_id: 'alice', job_id: 'first' });
    return { bucket: 'test', key, sizeBytes: Buffer.byteLength(content) };
  };
  await f.processor.process('first');
  assert.deepEqual(f.rows.get('first').documents, [
    { key: 'documents/alice/first/1.md', url: 'https://example.com/', title: 'Home' },
    { key: 'documents/alice/first/2.md', url: 'https://example.com/about', title: 'About' },
  ]);
});

test('partial document uploads cannot publish a completed searchable manifest', async () => {
  const f = fixture();
  f.rows.get('first').ownerId = 'alice';
  f.storage.putText = async key => {
    if (key.startsWith('documents/')) throw new Error('document upload failed');
    return { bucket: 'test', key, sizeBytes: 8 };
  };
  await assert.rejects(f.processor.process('first'), /document upload failed/);
  assert.equal(f.rows.get('first').status, 'failed');
  assert.equal(f.rows.get('first').documents, undefined);
});
