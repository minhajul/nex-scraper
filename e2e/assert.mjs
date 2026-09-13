// Assertions for the e2e suite: the full async scrape lifecycle against a
// running API + worker + fake S3 — including authentication and SSRF-guard
// checks. Exits non-zero on failure; e2e.sh prints process logs in that case.
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');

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

// 0. health endpoints stay unauthenticated (k8s probes cannot send keys)
const ready = await fetch(`${API}/health/ready`);
ok('GET /health/ready reports db up, no auth needed (200)', ready.status === 200, `got ${ready.status}`);

// 1. authentication: protected endpoints reject missing/invalid keys
const unauth = await postScrape(TARGET_URL, { 'content-type': 'application/json' });
ok('unauthenticated scrape -> 401', unauth.status === 401, `got ${unauth.status}`);
const badKey = await fetch(`${API}/api/scrape/00000000-0000-4000-8000-000000000000`, {
  headers: { authorization: 'Bearer wrong-key' },
});
ok('wrong API key -> 401 (before 404)', badKey.status === 401, `got ${badKey.status}`);

// 2. SSRF guard: private, reserved and internal hosts are rejected up front
const ssrfTargets = [
  'http://169.254.169.254/latest/meta-data/', // cloud metadata (link-local IP)
  'http://10.0.0.1/admin', // private IPv4 literal
  'http://[::1]:3002/health', // IPv6 loopback literal
  'http://localhost:3002/health', // loopback hostname
  'http://firecrawl-api.nex-scraper.svc.cluster.local:3002', // internal DNS
];
for (const target of ssrfTargets) {
  const res = await postScrape(target);
  ok(`SSRF guard rejects ${new URL(target).host}`, res.status === 400, `got ${res.status}`);
}

// 3. enqueue returns 202 immediately
const { status: postStatus, body: accepted } = await postScrape(TARGET_URL);
ok('POST /api/scrape returns 202', postStatus === 202, `got ${postStatus}`);
ok(
  '202 body carries id + statusUrl',
  typeof accepted.id === 'string' && accepted.statusUrl === `/api/scrape/${accepted.id}`,
  JSON.stringify(accepted),
);

// 4. poll the job to completion
let job = null;
for (let i = 0; i < 60; i++) {
  const res = await fetch(`${API}/api/scrape/${accepted.id}`, { headers: AUTH });
  job = await res.json();
  if (job.status === 'completed' || job.status === 'failed') break;
  await sleep(500);
}
ok('job reaches completed', job?.status === 'completed', `got ${job?.status} ${job?.error ?? ''}`);
ok('job row carries r2 key + size', typeof job?.r2Key === 'string' && job?.sizeBytes > 0);

// 5. the markdown object is really in storage
const object = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: job.r2Key }));
const markdown = await object.Body.transformToString('utf8');
ok(
  'object content-type is markdown',
  object.ContentType === 'text/markdown; charset=utf-8',
  object.ContentType,
);
ok('markdown contains the scraped url', markdown.includes(TARGET_URL));

// 6. validation errors
const bad = await postScrape('not-a-url');
ok('invalid url -> 400', bad.status === 400, `got ${bad.status}`);

const missing = await fetch(`${API}/api/scrape/00000000-0000-4000-8000-000000000000`, {
  headers: AUTH,
});
ok('unknown job -> 404', missing.status === 404, `got ${missing.status}`);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.error(`FAILED: ${failures.join(', ')}`);
  process.exit(1);
}
