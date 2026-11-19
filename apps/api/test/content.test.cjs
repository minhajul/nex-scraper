const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JobsService } = require('../dist/scrape/jobs.service');

function service(job) {
  const jobs = new JobsService({ get: () => undefined });
  jobs.runtime = { repository: { getMarkdown: async (id, ownerId) => {
    assert.equal(id, 'test'); assert.equal(ownerId, 'alice');
    return job;
  } } };
  return jobs;
}

test('content requires an existing completed job of the owner', async () => {
  await assert.rejects(service(null).getContent('test', 'alice'), error => error.getStatus() === 404);
  for (const status of ['queued', 'running', 'failed']) {
    await assert.rejects(service({ status, markdown: null }).getContent('test', 'alice'), error => error.getStatus() === 409);
  }
  // Completed before Markdown moved into Postgres and never copied over.
  await assert.rejects(service({ status: 'completed', markdown: null }).getContent('test', 'alice'),
    error => error.getStatus() === 410 && /no longer available/.test(error.message));
});

test('content returns the stored Markdown literally', async () => {
  const markdown = '<script>alert("test")</script>\n# Content';
  assert.deepEqual(await service({ status: 'completed', markdown }).getContent('test', 'alice'), { markdown });
});
