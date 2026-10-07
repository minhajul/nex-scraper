const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { SearchClient } = require('../dist/search/search.client');
const { SearchService } = require('../dist/search/search.service');
const { SearchController, SearchDto } = require('../dist/search/search.controller');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');

test('managed search applies the authenticated folder prefix before retrieval', async () => {
  const client = new SearchClient('account', 'instance', 'secret', 'default', async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/account/ai-search/namespaces/default/instances/instance/search');
    assert.equal(options.headers.Authorization, 'Bearer secret');
    assert.deepEqual(JSON.parse(options.body), { query: 'pricing', ai_search_options: { retrieval: { filters: {
      folder: { $gte: 'documents/alice/', $lt: 'documents/alice0' },
    } } } });
    return Response.json({ success: true, result: { chunks: [{ id: 'one', score: .8, text: 'Prices', item: { key: 'documents/alice/job/1.md' } }] } });
  });
  assert.equal((await client.search('pricing', 'alice'))[0].text, 'Prices');
});

test('provider errors and malformed responses are rejected', async () => {
  for (const response of [new Response('secret internal error', { status: 500 }), Response.json({ success: false }), Response.json({ success: true, result: { chunks: 'invalid' } })]) {
    await assert.rejects(new SearchClient('a', 'b', 'secret', 'default', async () => response).search('q', 'owner'));
  }
});

test('search only returns documents belonging to completed jobs of the caller', async t => {
  t.mock.method(SearchClient.prototype, 'search', async () => [
    { id: 'good', score: .9, text: 'Owned text', item: { key: 'owned' } },
    { id: 'other', score: .8, text: 'Other user secret', item: { key: 'other' } },
    { id: 'failed', score: .7, text: 'Failed upload', item: { key: 'failed' } },
  ]);
  const service = new SearchService({ get: () => 'configured' }, { pool: { query: async (sql, params) => {
    assert.match(sql, /j.owner_id = \$1 AND j.status = 'completed'/);
    assert.equal(params[0], 'alice');
    return { rows: [{ id: 'job', document: { key: 'owned', title: 'Page', url: 'https://example.com' } }] };
  } } });
  assert.deepEqual((await service.search('query', 'alice')).results, [
    { id: 'good', score: .9, text: 'Owned text', jobId: 'job', title: 'Page', url: 'https://example.com' },
  ]);
});

test('search requires a user session and reports missing configuration safely', async () => {
  const service = new SearchService({ get: () => undefined }, {});
  await assert.rejects(service.search('q', 'alice'), e => e.getStatus() === 503);
  assert.throws(() => new SearchController(service).search({ query: 'q' }, {}), e => e.getStatus() === 401);
});

test('query validation trims input and rejects blank, long and non-string queries', async () => {
  assert.equal(plainToInstance(SearchDto, { query: '  pricing  ' }).query, 'pricing');
  for (const query of ['   ', 'x'.repeat(1001), 42]) {
    assert.ok((await validate(plainToInstance(SearchDto, { query }))).length);
  }
});
