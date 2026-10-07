import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { Pool } = require('pg');
const { PgBoss } = require('pg-boss');
const { SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS } = require('./dist/jobs/policy');
const { JobsRepository } = require('./dist/jobs/repository');

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3100';
const S3_ENDPOINT = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:9000';
const S3_BUCKET = process.env.E2E_S3_BUCKET ?? 'nex-e2e';
const API_KEY = process.env.E2E_API_KEY ?? 'e2e-test-key';
const TARGET_URL = 'https://example.com/e2e-verification-page';

const AUTH = { authorization: `Bearer ${API_KEY}` };
const JSON_AUTH = { ...AUTH, 'content-type': 'application/json' };

let pass = 0;
const failures = [];
function ok(name, condition, detail = '') {
  if (condition) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function postScrape(url, headers = JSON_AUTH) {
  const res = await fetch(`${API}/api/scrape`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: 'S3RVER', secretAccessKey: 'S3RVER' },
});

const ready = await fetch(`${API}/health/ready`);
ok('GET /health/ready reports db up, no auth needed (200)', ready.status === 200, `got ${ready.status}`);

const page = await fetch(API);
ok('web interface is served as HTML', page.status === 200 && page.headers.get('content-type')?.includes('text/html'));
ok('web interface does not embed the API key', !(await page.text()).includes(API_KEY));
ok('web interface forbids embedding in frames', page.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
for (const path of ['/api/scrape', '/api/scrape/00000000-0000-4000-8000-000000000000/content']) {
  ok(`${path} requires authentication`, (await fetch(API + path)).status === 401);
}

const unauth = await postScrape(TARGET_URL, { 'content-type': 'application/json' });
ok('unauthenticated scrape -> 401', unauth.status === 401, `got ${unauth.status}`);
const badKey = await fetch(`${API}/api/scrape/00000000-0000-4000-8000-000000000000`, {
  headers: { authorization: 'Bearer wrong-key' },
});
ok('wrong API key -> 401 (before 404)', badKey.status === 401, `got ${badKey.status}`);

const ssrfTargets = [
  'http://169.254.169.254/latest/meta-data/',
  'http://10.0.0.1/admin',
  'http://10.1.2.3/admin',
  'http://0.1.2.3/admin',
  'http://[::1]:3002/health',
  'http://localhost:3002/health',
  'http://firecrawl-api.nex-scraper.svc.cluster.local:3002',
];
for (const target of ssrfTargets) {
  const res = await postScrape(target);
  ok(`SSRF guard rejects ${new URL(target).host}`, res.status === 400, `got ${res.status}`);
}

const { status: postStatus, body: accepted } = await postScrape(TARGET_URL);
ok('POST /api/scrape returns 202', postStatus === 202, `got ${postStatus}`);
ok(
  '202 body carries id + statusUrl',
  typeof accepted.id === 'string' && accepted.statusUrl === `/api/scrape/${accepted.id}`,
  JSON.stringify(accepted),
);

let job = null;
for (let i = 0; i < 60; i++) {
  const res = await fetch(`${API}/api/scrape/${accepted.id}`, { headers: AUTH });
  job = await res.json();
  if (job.status === 'completed' || job.status === 'failed') break;
  await sleep(500);
}
ok('job reaches completed', job?.status === 'completed', `got ${job?.status} ${job?.error ?? ''}`);
ok('job row carries r2 key + size', job?.r2Key === `scrapes/${accepted.id}.md` && job?.sizeBytes > 0);

const object = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: job.r2Key }));
const markdown = await object.Body.transformToString('utf8');
ok(
  'object content-type is markdown',
  object.ContentType === 'text/markdown; charset=utf-8',
  object.ContentType,
);
ok('markdown contains the scraped url', markdown.includes(TARGET_URL));

const contentResponse = await fetch(`${API}/api/scrape/${accepted.id}/content`, { headers: AUTH });
ok('content endpoint reads the stored Markdown', contentResponse.status === 200 && (await contentResponse.json()).markdown === markdown);
ok('content response is not cached', contentResponse.headers.get('cache-control') === 'no-store');
const recentResponse = await fetch(`${API}/api/scrape`, { headers: AUTH });
const recentJobs = await recentResponse.json();
ok('recent jobs include the completed scrape', recentResponse.status === 200 && recentJobs.length <= 25 && recentJobs.some(row => row.id === accepted.id && row.status === 'completed'));
const missingContent = await fetch(`${API}/api/scrape/00000000-0000-4000-8000-000000000000/content`, { headers: AUTH });
ok('unknown content job returns 404', missingContent.status === 404);

const crawlAcceptedResponse = await fetch(`${API}/api/scrape`, {
  method:'POST',headers:JSON_AUTH,body:JSON.stringify({url:'https://example.com/',mode:'crawl'}),
});
const crawlAccepted = await crawlAcceptedResponse.json();
ok('website crawl is accepted with the existing API', crawlAcceptedResponse.status === 202);
let crawlJob;
for(let i=0;i<60;i++) {
  crawlJob = await (await fetch(API+crawlAccepted.statusUrl,{headers:AUTH})).json();
  if(crawlJob.status === 'completed' || crawlJob.status === 'failed') break;
  await sleep(500);
}
ok('website crawl saves both pages and kind', crawlJob?.status === 'completed' && crawlJob.kind === 'crawl' && crawlJob.pageCount === 2 && crawlJob.pageTotal === 2,JSON.stringify(crawlJob));
const crawlContent = await (await fetch(`${API}/api/scrape/${crawlAccepted.id}/content`,{headers:AUTH})).json();
ok('website Markdown includes source URLs and both pages', crawlContent.markdown?.includes('https://example.com/crawl-one') && crawlContent.markdown?.includes('# Second website page'));
const queuePool = new Pool({connectionString:process.env.E2E_DATABASE_URL});
try {
  const {rows} = await queuePool.query('SELECT expire_seconds FROM pgboss.job WHERE data->>\'jobId\' = $1',[crawlAccepted.id]);
  ok('website queue message has a longer expiry', Number(rows[0]?.expire_seconds) === 660);
} finally { await queuePool.end(); }
const invalidMode = await fetch(`${API}/api/scrape`,{method:'POST',headers:JSON_AUTH,body:JSON.stringify({url:TARGET_URL,mode:'unlimited'})});
ok('invalid website mode is rejected', invalidMode.status === 400);

const bad = await postScrape('not-a-url');
ok('invalid url -> 400', bad.status === 400, `got ${bad.status}`);

const missing = await fetch(`${API}/api/scrape/00000000-0000-4000-8000-000000000000`, {
  headers: AUTH,
});
ok('unknown job -> 404', missing.status === 404, `got ${missing.status}`);

const boss = new PgBoss({ connectionString: process.env.E2E_DATABASE_URL });
try {
  await boss.start();
  const queue = await boss.getQueue(SCRAPE_QUEUE);
  ok('existing queue retries are disabled', queue.retryLimit === 0);
  ok('existing queue expiry matches policy', queue.expireInSeconds === SCRAPE_QUEUE_OPTIONS.expireInSeconds);
  const [message] = await boss.findJobs(SCRAPE_QUEUE, { data: { jobId: accepted.id } });
  ok('published message uses explicit retry and expiry policy',
    message?.retryLimit === 0 && message?.expireInSeconds === SCRAPE_QUEUE_OPTIONS.expireInSeconds);
} finally {
  await boss.stop();
}

const pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL });
try {
  const repository = new JobsRepository(pool);
  const row = await repository.createJob(TARGET_URL);
  const claims = await Promise.all([repository.claimJob(row.id), repository.claimJob(row.id)]);
  ok('only one concurrent claim succeeds', claims.filter(Boolean).length === 1);
  const running = await repository.getJobById(row.id);
  ok('claim increments attempts once and clears finishedAt', running.attempts === 1 && running.finishedAt === null);
  const result = { bucket: S3_BUCKET, key: `scrapes/${row.id}.md`, sizeBytes: 1 };
  ok('running job can complete', await repository.markCompleted(row.id, result));
  ok('completed job cannot be claimed', await repository.claimJob(row.id) === null);
  ok('completed job cannot become failed', !await repository.markFailed(row.id, 'late failure'));
  ok('completed job cannot complete twice', !await repository.markCompleted(row.id, result));

  const interrupted = await repository.createJob(TARGET_URL);
  await repository.claimJob(interrupted.id);
  await pool.query("UPDATE jobs SET updated_at = now() - interval '1 hour' WHERE id = $1", [interrupted.id]);
  const reaped = await repository.reapStaleRunning();
  ok('reaper fails interrupted running jobs', reaped.includes(interrupted.id));
  ok('reaped job cannot complete late', !await repository.markCompleted(interrupted.id, result));
  ok('reaped job keeps its recovery error', (await repository.getJobById(interrupted.id)).error.includes('reaped:'));

  const fresh = await repository.createJob(TARGET_URL);
  await repository.claimJob(fresh.id);
  const runningContent = await fetch(`${API}/api/scrape/${fresh.id}/content`, { headers: AUTH });
  ok('incomplete job content returns 409', runningContent.status === 409);
  ok('reaper leaves fresh work running', !(await repository.reapStaleRunning()).includes(fresh.id));
  await repository.markFailed(fresh.id, 'test cleanup');

} finally {
  await pool.end();
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.error(`FAILED: ${failures.join(', ')}`);
  process.exit(1);
}
