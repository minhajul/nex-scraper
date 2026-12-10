const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JobsService } = require('../dist/scrape/jobs.service');
const { jobMarkdown } = require('../dist/jobs/content');

function service(job) {
  const jobs = new JobsService({ get: () => undefined });
  jobs.runtime = {
    repository: {
      getContent: async (id, ownerId) => {
        assert.equal(id, 'test');
        assert.equal(ownerId, 'alice');
        return job;
      },
    },
  };
  return jobs;
}

test('content requires an existing completed job of the owner', async () => {
  await assert.rejects(service(null).getContent('test', 'alice'), (error) => error.getStatus() === 404);
  for (const status of ['queued', 'running', 'failed']) {
    await assert.rejects(
      service({ status, kind: 'scrape', pages: [] }).getContent('test', 'alice'),
      (error) => error.getStatus() === 409,
    );
  }
  // A completed job whose content was never stored.
  await assert.rejects(
    service({ status: 'completed', kind: 'scrape', pages: [] }).getContent('test', 'alice'),
    (error) => error.getStatus() === 410 && /no longer available/.test(error.message),
  );
});

test("content returns a single page's Markdown literally", async () => {
  const markdown = '<script>alert("test")</script>\n# Content';
  const pages = [{ url: 'https://ex.com/', title: 'Ex', markdown }];
  assert.deepEqual(await service({ status: 'completed', kind: 'scrape', pages }).getContent('test', 'alice'), {
    markdown,
  });
});

test("a crawl's content lists each page under its title and source, in order", () => {
  const pages = [
    { url: 'https://ex.com/', title: 'Home', markdown: 'Welcome' },
    { url: 'https://ex.com/about', title: 'About', markdown: 'Us' },
  ];
  assert.equal(
    jobMarkdown('crawl', pages),
    '# Home\n\nSource: https://ex.com/\n\nWelcome\n\n---\n\n# About\n\nSource: https://ex.com/about\n\nUs',
  );
  assert.equal(jobMarkdown('upload', [pages[0]]), 'Welcome');
});
