// Assertions for the e2e suite: the full async scrape lifecycle against a
// running API + worker + fake S3. Exits non-zero on the first category of
// failure; e2e.sh prints process logs in that case.
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3100';
const S3_ENDPOINT = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:9000';
const S3_BUCKET = process.env.E2E_S3_BUCKET ?? 'nex-e2e';
const TARGET_URL = 'https://example.com/e2e-verification-page';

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

const s3 = new S3Client({
  region: 'auto',
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: 'S3RVER', secretAccessKey: 'S3RVER' },
});

// 0. readiness endpoint reflects the DB
const ready = await fetch(`${API}/health/ready`);
ok('GET /health/ready reports db up (200)', ready.status === 200, `got ${ready.status}`);

// 1. enqueue returns 202 immediately
const post = await fetch(`${API}/api/scrape`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ url: TARGET_URL }),
});
const accepted = await post.json().catch(() => ({}));
ok('POST /api/scrape returns 202', post.status === 202, `got ${post.status}`);
ok(
  '202 body carries id + statusUrl',
  typeof accepted.id === 'string' && accepted.statusUrl === `/api/scrape/${accepted.id}`,
  JSON.stringify(accepted),
);

// 2. poll the job to completion
let job = null;
for (let i = 0; i < 60; i++) {
  const res = await fetch(`${API}/api/scrape/${accepted.id}`);
  job = await res.json();
  if (job.status === 'completed' || job.status === 'failed') break;
  await sleep(500);
}
ok('job reaches completed', job?.status === 'completed', `got ${job?.status} ${job?.error ?? ''}`);
ok('job row carries r2 key + size', typeof job?.r2Key === 'string' && job?.sizeBytes > 0);

// 3. the markdown object is really in storage
const object = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: job.r2Key }));
const markdown = await object.Body.transformToString('utf8');
ok('object content-type is markdown', object.ContentType === 'text/markdown; charset=utf-8', object.ContentType);
ok('markdown contains the scraped url', markdown.includes(TARGET_URL));

// 4. validation errors
const bad = await fetch(`${API}/api/scrape`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ url: 'not-a-url' }),
});
ok('invalid url -> 400', bad.status === 400, `got ${bad.status}`);

const missing = await fetch(`${API}/api/scrape/00000000-0000-4000-8000-000000000000`);
ok('unknown job -> 404', missing.status === 404, `got ${missing.status}`);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.error(`FAILED: ${failures.join(', ')}`);
  process.exit(1);
}
