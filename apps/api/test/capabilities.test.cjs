const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { CapabilitiesController } = require('../dist/capabilities.controller');

const config = (values) => ({ get: (key) => values[key] });

test('the Ask page is enabled once an Anthropic API key is set', () => {
  assert.deepEqual(new CapabilitiesController(config({})).get(), { search: { enabled: false, model: null } });
  assert.deepEqual(new CapabilitiesController(config({ ANTHROPIC_API_KEY: 'sk-test' })).get(),
    { search: { enabled: true, model: 'claude-opus-5-5' } });
  assert.deepEqual(new CapabilitiesController(config({ ANTHROPIC_API_KEY: '"sk-test"', ANTHROPIC_MODEL: 'claude-sonnet-5-5' })).get(),
    { search: { enabled: true, model: 'claude-sonnet-5-5' } });
});
