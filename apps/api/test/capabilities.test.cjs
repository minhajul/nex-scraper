const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { CapabilitiesController } = require('../dist/capabilities.controller');

const config = (values) => ({ get: (key) => values[key] });

test('search is disabled until account, token and instance are all set', () => {
  const partial = new CapabilitiesController(config({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' }));
  assert.deepEqual(partial.get().search, { enabled: false, model: null });

  const search = { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok', AI_SEARCH_INSTANCE: '"memory"' };
  assert.deepEqual(new CapabilitiesController(config(search)).get(), { search: { enabled: true, model: null } });
});

test('the Q&A model is reported once search and an Anthropic API key are set', () => {
  const search = { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok', AI_SEARCH_INSTANCE: 'memory' };
  assert.deepEqual(new CapabilitiesController(config({ ...search, ANTHROPIC_API_KEY: 'sk-test' })).get(),
    { search: { enabled: true, model: 'claude-opus-5-5' } });
  assert.deepEqual(new CapabilitiesController(config({ ...search, ANTHROPIC_API_KEY: 'sk-test', ANTHROPIC_MODEL: 'claude-sonnet-5-5' })).get(),
    { search: { enabled: true, model: 'claude-sonnet-5-5' } });
  assert.deepEqual(new CapabilitiesController(config({ ANTHROPIC_API_KEY: 'sk-test' })).get(),
    { search: { enabled: false, model: null } });
});
