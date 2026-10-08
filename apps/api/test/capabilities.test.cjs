const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { CapabilitiesController, storageKind } = require('../dist/capabilities.controller');

const config = (values) => ({ get: (key) => values[key] });

test('storage is reported as R2 only for Cloudflare R2 endpoints', () => {
  assert.equal(storageKind('https://abc123.r2.cloudflarestorage.com'), 'r2');
  assert.equal(storageKind('http://local-s3:8333'), 's3');
  assert.equal(storageKind('https://r2.cloudflarestorage.com.evil.test'), 's3');
  assert.equal(storageKind(undefined), 's3');
});

test('search is disabled until account, token and instance are all set', () => {
  const partial = new CapabilitiesController(config({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' }));
  assert.deepEqual(partial.get().search, { enabled: false, model: null });

  const full = new CapabilitiesController(config({
    S3_ENDPOINT: 'https://abc.r2.cloudflarestorage.com',
    CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok', AI_SEARCH_INSTANCE: '"memory"',
  }));
  assert.deepEqual(full.get(), {
    storage: 'r2',
    search: { enabled: true, model: '@cf/meta/llama-3.1-8b-instruct' },
  });
});
