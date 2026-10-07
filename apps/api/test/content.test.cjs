const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JobsService } = require('../dist/scrape/jobs.service');

function service(job, configured = true) {
  const config = { get: key => configured ? ({ S3_ENDPOINT: 'http://localhost:8333', S3_ACCESS_KEY_ID: 'test', S3_SECRET_ACCESS_KEY: 'test' })[key] : undefined };
  const jobs = new JobsService(config);
  jobs.getJob = async () => job;
  return jobs;
}

const completed = { status: 'completed', r2Bucket: 'recorded-bucket', r2Key: 'scrapes/recorded-job.md' };

test('content requires an existing completed job', async () => {
  await assert.rejects(service(null).getContent('missing'), error => error.getStatus() === 404);
  for (const status of ['queued', 'running', 'failed']) {
    await assert.rejects(service({ ...completed, status }).getContent('test'), error => error.getStatus() === 409);
  }
});

test('content uses the recorded object location and preserves Markdown literally', async () => {
  const jobs = service(completed);
  jobs.storage = { getText: async (bucket, key) => {
    assert.equal(bucket, completed.r2Bucket); assert.equal(key, completed.r2Key);
    return '<script>alert("test")</script>\n# Content';
  } };
  assert.deepEqual(await jobs.getContent('test'), { markdown: '<script>alert("test")</script>\n# Content' });
});

test('missing storage configuration and storage failures return a safe 503', async () => {
  await assert.rejects(service(completed, false).getContent('test'), error => error.getStatus() === 503);
  const jobs = service(completed);
  jobs.storage = { getText: async () => { throw new Error('secret provider detail'); } };
  await assert.rejects(jobs.getContent('test'), error => error.getStatus() === 503 && !error.message.includes('secret provider detail'));
});
