import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PgBoss } = require('pg-boss');
const { SCRAPE_QUEUE } = require('./dist/jobs/policy');
const boss = new PgBoss({ connectionString: process.env.E2E_DATABASE_URL });
try {
  await boss.start();
  let job;
  for (let i = 0; i < 30; i++) {
    [job] = await boss.findJobs(SCRAPE_QUEUE, { data: { jobId: process.env.E2E_JOB_ID } });
    if (job?.state === 'failed') break;
    await sleep(100);
  }
  assert.equal(job?.state, 'failed');
  assert.equal(job.retryLimit, 0);
  assert.equal(job.retryCount, 0);
  console.log('  PASS  failed queue job is terminal with no retries');
} finally {
  await boss.stop();
}
