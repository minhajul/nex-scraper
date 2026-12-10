const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ScrapeProcessor } = require('../dist/processor');

function fixture() {
  const rows = new Map(
    ['first', 'second'].map((id) => [id, { id, url: 'https://example.com/', status: 'queued', attempts: 0 }]),
  );
  const completions = [];
  let scrapes = 0;
  // Like the SQL: writes only reach a job still running on the attempt that claimed it.
  const current = (id, attempt) => {
    const row = rows.get(id);
    return row.status === 'running' && row.attempts === attempt ? row : null;
  };
  const repository = {
    // Like the SQL: the oldest queued row is marked running, its attempts counted, and returned.
    async claimNextJob() {
      const row = [...rows.values()].find((r) => r.status === 'queued');
      if (!row) return null;
      Object.assign(row, { status: 'running', attempts: row.attempts + 1 });
      return { ...row };
    },
    async markCompleted(id, ownerId, attempt, result) {
      const row = current(id, attempt);
      if (!row) return false;
      Object.assign(row, result, { status: 'completed', storedFor: ownerId });
      completions.push(id);
      return true;
    },
    async markFailed(id, attempt, error) {
      const row = current(id, attempt);
      if (!row) return false;
      Object.assign(row, { status: 'failed', error });
      return true;
    },
    async updateCrawlProgress(id, attempt, completed) {
      const row = current(id, attempt);
      if (!row) throw new Error(`Job ${id} is no longer running`);
      row.pageCount = completed;
    },
    // Like reapStaleRunning: requeue with progress reset, or fail after two attempts.
    reap(id) {
      const row = rows.get(id);
      if (row.attempts < 2) Object.assign(row, { status: 'queued', pageCount: 0 });
      else Object.assign(row, { status: 'failed', error: 'Interrupted' });
    },
  };
  const firecrawl = {
    async scrapeMarkdown(url) {
      scrapes++;
      return { pages: [{ url, markdown: '# Result' }] };
    },
  };
  return {
    rows,
    completions,
    repository,
    firecrawl,
    get scrapes() {
      return scrapes;
    },
    processor: new ScrapeProcessor(repository, firecrawl),
  };
}

test('queued jobs are claimed oldest first, each scraped once', async () => {
  const f = fixture();
  assert.equal(await f.processor.processNext(), true);
  assert.deepEqual(f.completions, ['first']);
  assert.equal(await f.processor.processNext(), true);
  assert.equal(await f.processor.processNext(), false);
  assert.deepEqual(f.completions, ['first', 'second']);
  assert.equal(f.rows.get('first').pages[0].markdown, '# Result');
  assert.equal(f.scrapes, 2);
});

test('workers claiming at the same time never take the same job', async () => {
  const f = fixture();
  const worked = await Promise.all([f.processor.processNext(), f.processor.processNext(), f.processor.processNext()]);
  assert.deepEqual(worked.sort(), [false, true, true]);
  assert.equal(f.scrapes, 2);
  assert.deepEqual(f.completions.sort(), ['first', 'second']);
});

test('a failed job records its error and is not claimed again', async () => {
  const f = fixture();
  f.repository.markCompleted = async () => {
    throw new Error('database unavailable');
  };
  assert.equal(await f.processor.processNext(), true);
  assert.equal(f.rows.get('first').status, 'failed');
  assert.match(f.rows.get('first').error, /database unavailable/);
  await f.processor.processNext();
  assert.equal(f.rows.get('second').status, 'failed');
  assert.equal(await f.processor.processNext(), false);
  assert.equal(f.scrapes, 2);
});

test('claim errors are thrown for the worker loop to report', async () => {
  const f = fixture();
  f.repository.claimNextJob = async () => {
    throw new Error('connection refused');
  };
  await assert.rejects(f.processor.processNext(), /connection refused/);
});

test('a late completion cannot overwrite a job already failed by recovery', async () => {
  const f = fixture();
  f.firecrawl.scrapeMarkdown = async () => {
    Object.assign(f.rows.get('first'), { status: 'failed', error: 'interrupted' });
    return { pages: [{ url: 'https://example.com/', markdown: '# Late' }] };
  };
  await f.processor.processNext();
  assert.equal(f.rows.get('first').error, 'interrupted');
});

test('website jobs record progress and save combined content with page details', async () => {
  const f = fixture();
  f.rows.get('first').kind = 'crawl';
  f.repository.updateCrawlProgress = async (id, attempt, completed) => {
    assert.equal(id, 'first');
    assert.equal(attempt, 1);
    assert.equal(completed, 2);
  };
  f.firecrawl.crawlMarkdown = async (_url, progress) => {
    await progress(2);
    return {
      pages: [
        { url: 'https://example.com/', title: 'Page one', markdown: 'One' },
        { url: 'https://example.com/2', title: 'Page two', markdown: 'Two' },
      ],
      title: 'Website',
      pageCount: 2,
      pageTotal: 3,
      warning: 'One page failed',
    };
  };
  await f.processor.processNext();
  assert.equal(f.scrapes, 0);
  assert.equal(f.rows.get('first').pages.length, 2);
  assert.equal(f.rows.get('first').warning, 'One page failed');
  const combined =
    '# Page one\n\nSource: https://example.com/\n\nOne\n\n---\n\n# Page two\n\nSource: https://example.com/2\n\nTwo';
  assert.equal(f.rows.get('first').sizeBytes, Buffer.byteLength(combined));
});

test('crawl pages are stored for their owner, without empty pages', async () => {
  const f = fixture();
  Object.assign(f.rows.get('first'), { kind: 'crawl', ownerId: 'alice' });
  f.firecrawl.crawlMarkdown = async () => ({
    pages: [
      { url: 'https://example.com/', title: 'Home', markdown: 'Home content' },
      { url: 'https://example.com/empty', title: 'Empty', markdown: '  ' },
      { url: 'https://example.com/about', markdown: 'About content' },
    ],
  });
  await f.processor.processNext();
  const row = f.rows.get('first');
  assert.equal(row.storedFor, 'alice');
  // Empty pages are dropped before the size is measured, so it matches the stored content.
  assert.deepEqual(row.pages, [
    { url: 'https://example.com/', title: 'Home', markdown: 'Home content' },
    { url: 'https://example.com/about', title: 'https://example.com/about', markdown: 'About content' },
  ]);
  assert.equal(
    row.sizeBytes,
    Buffer.byteLength(
      '# Home\n\nSource: https://example.com/\n\nHome content\n\n---\n\n# https://example.com/about\n\nSource: https://example.com/about\n\nAbout content',
    ),
  );
});

test('a single-page scrape is stored as one page', async () => {
  const f = fixture();
  f.rows.get('first').ownerId = 'alice';
  await f.processor.processNext();
  assert.deepEqual(f.rows.get('first').pages, [
    { url: 'https://example.com/', title: 'https://example.com/', markdown: '# Result' },
  ]);
});

test('uploaded documents are converted through a signed link and stored under their file name', async () => {
  const f = fixture();
  Object.assign(f.rows.get('first'), {
    kind: 'upload',
    ownerId: 'alice',
    url: 'Q3.pdf',
    fileName: 'Q3.pdf',
    fileKey: 'uploads/alice/x/Q3.pdf',
    fileType: 'application/pdf',
  });
  const signed = 'http://rustfs:9000/nex-uploads/uploads/alice/x/Q3.pdf?X-Amz-Signature=secret';
  const processor = new ScrapeProcessor(f.repository, f.firecrawl, {
    storage: {
      signedGetUrl: async (key) => {
        assert.equal(key, 'uploads/alice/x/Q3.pdf');
        return signed;
      },
    },
    converter: {
      scrapeMarkdown: async (url) => {
        assert.equal(url, signed);
        return { pages: [{ url, markdown: '# Revenue' }], title: '' };
      },
    },
  });
  await processor.processNext();
  const row = f.rows.get('first');
  assert.equal(row.status, 'completed');
  assert.equal(row.title, 'Q3.pdf');
  assert.deepEqual(row.pages, [{ url: 'Q3.pdf', title: 'Q3.pdf', markdown: '# Revenue' }]);
});

test('uploaded text is stored as-is, and conversion errors never show the signed link', async () => {
  const f = fixture();
  Object.assign(f.rows.get('first'), {
    kind: 'upload',
    fileName: 'notes.md',
    fileKey: 'k1',
    fileType: 'text/markdown; charset=utf-8',
  });
  Object.assign(f.rows.get('second'), {
    kind: 'upload',
    fileName: 'scan.pdf',
    fileKey: 'k2',
    fileType: 'application/pdf',
  });
  const signed = 'http://rustfs:9000/b/k2?X-Amz-Signature=secret';
  const processor = new ScrapeProcessor(f.repository, f.firecrawl, {
    storage: { getText: async () => '# Notes', signedGetUrl: async () => signed },
    converter: {
      scrapeMarkdown: async (url) => {
        throw new Error(`Firecrawl found no readable text on ${url}`);
      },
    },
  });
  await processor.processNext();
  assert.equal(f.rows.get('first').pages[0].markdown, '# Notes');
  await processor.processNext();
  assert.equal(f.rows.get('second').error, 'Firecrawl found no readable text on scan.pdf');
});

test('upload jobs fail clearly when the worker has no file conversion', async () => {
  const f = fixture();
  Object.assign(f.rows.get('first'), { kind: 'upload', fileName: 'a.pdf', fileKey: 'k', fileType: 'application/pdf' });
  await f.processor.processNext();
  assert.match(f.rows.get('first').error, /File conversion is not set up/);
});

test('a requeued crawl reruns from scratch and the interrupted run can no longer write to it', async () => {
  const f = fixture();
  f.rows.get('first').kind = 'crawl';
  let runs = 0;
  let resumeFirstRun;
  const firstRunWaiting = new Promise((resolve) => {
    f.firecrawl.crawlMarkdown = async (_url, progress) => {
      runs++;
      if (runs === 1) {
        await progress(7);
        // The worker stalls here (a deploy, say) until the reaper has requeued the job.
        await new Promise((resume) => {
          resumeFirstRun = resume;
          resolve();
        });
        await progress(8);
        return { pages: [{ url: 'https://example.com/stale', markdown: 'Stale' }] };
      }
      await progress(1);
      return { pages: [{ url: 'https://example.com/', markdown: 'Fresh' }], pageTotal: 1 };
    };
  });
  const interrupted = f.processor.processNext();
  await firstRunWaiting;
  assert.equal(f.rows.get('first').pageCount, 7);
  f.repository.reap('first');
  assert.equal(f.rows.get('first').status, 'queued');
  assert.equal(f.rows.get('first').pageCount, 0);
  // The requeued job is still the oldest, so it is claimed again before 'second'.
  await f.processor.processNext();
  assert.equal(f.rows.get('first').attempts, 2);
  assert.equal(f.rows.get('first').status, 'completed');
  resumeFirstRun();
  await interrupted;
  const row = f.rows.get('first');
  assert.equal(row.status, 'completed');
  assert.equal(row.pageCount, 1);
  assert.deepEqual(row.pages, [{ url: 'https://example.com/', title: 'https://example.com/', markdown: 'Fresh' }]);
  assert.equal(row.error, undefined);
  assert.equal(runs, 2);
});

test('a job interrupted on its second attempt is failed, not requeued', async () => {
  const f = fixture();
  f.rows.get('first').attempts = 1;
  f.firecrawl.scrapeMarkdown = async () => {
    f.repository.reap('first');
    return { pages: [{ url: 'https://example.com/', markdown: '# Late' }] };
  };
  await f.processor.processNext();
  assert.equal(f.rows.get('first').status, 'failed');
  assert.equal(f.rows.get('first').error, 'Interrupted');
});
