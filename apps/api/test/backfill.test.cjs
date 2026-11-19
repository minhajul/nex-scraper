const assert = require('node:assert/strict');
const { test } = require('node:test');
const { backfillPages } = require('../dist/search/backfill');

test('backfill copies every earlier job from R2 in batches and skips failures', async () => {
  const saved = [];
  const errors = [];
  const repository = {
    jobsMissingPages: async (skip) => JOBS.filter(job => !skip.includes(job.id)).slice(0, 2),
    savePages: async (jobId, ownerId, pages) => saved.push([jobId, ownerId, pages]),
  };
  const JOBS = [
      { id: 'crawl', ownerId: 'alice', url: 'https://ex.com/', title: 'Site', bucket: 'b', key: 'scrapes/crawl.md',
        documents: [{ key: 'documents/alice/crawl/1.md', url: 'https://ex.com/', title: 'Home' }] },
      { id: 'single', ownerId: 'alice', url: 'https://ex.com/p', title: null, bucket: 'b', key: 'scrapes/single.md', documents: [] },
      { id: 'missing', ownerId: 'alice', url: 'https://ex.com/m', title: 'M', bucket: 'b', key: 'scrapes/missing.md', documents: [] },
  ];
  const storage = { getText: async (bucket, key) => {
    if (key === 'scrapes/missing.md') throw new Error('NoSuchKey');
    return `text of ${key}`;
  } };
  assert.equal(await backfillPages(repository, storage, message => errors.push(message)), 2);
  assert.deepEqual(saved, [
    ['crawl', 'alice', [{ url: 'https://ex.com/', title: 'Home', markdown: 'text of documents/alice/crawl/1.md' }]],
    ['single', 'alice', [{ url: 'https://ex.com/p', title: 'https://ex.com/p', markdown: 'text of scrapes/single.md' }]],
  ]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /job missing: NoSuchKey/);
});
