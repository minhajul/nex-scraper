const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { CapabilitiesController } = require('../dist/capabilities.controller');

const config = (values) => ({ get: (key) => values[key] });

test('search is disabled until account, token and instance are all set', () => {
  const partial = new CapabilitiesController(config({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' }));
  assert.deepEqual(partial.get().search, { enabled: false, model: null });

  const full = new CapabilitiesController(config({
    CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok', AI_SEARCH_INSTANCE: '"memory"',
  }));
  assert.deepEqual(full.get(), {
    search: { enabled: true, model: '@cf/meta/llama-3.1-8b-instruct' },
  });
});
