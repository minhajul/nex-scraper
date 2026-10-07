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
