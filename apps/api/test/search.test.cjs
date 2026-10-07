const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { SearchClient } = require('../dist/search/search.client');
const { SearchService } = require('../dist/search/search.service');
const { WorkersAiClient, AiSearchChatClient } = require('../dist/search/llm.client');
const { AskService } = require('../dist/search/ask.service');
const { SearchController, SearchDto, AskDto } = require('../dist/search/search.controller');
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

test('workers ai client executes model prompt with auth and returns generated response', async () => {
  const client = new WorkersAiClient('acc123', 'tok456', '@cf/meta/llama-3.1-8b-instruct', async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/acc123/ai/run/@cf/meta/llama-3.1-8b-instruct');
    assert.equal(options.headers.Authorization, 'Bearer tok456');
    const body = JSON.parse(options.body);
    assert.equal(body.messages[0].content, 'system prompt');
    assert.equal(body.messages[1].content, 'user prompt');
    return Response.json({ success: true, result: { response: 'This is the synthesized answer.' } });
  });

  const answer = await client.generate([
    { role: 'system', content: 'system prompt' },
    { role: 'user', content: 'user prompt' },
  ]);
  assert.equal(answer, 'This is the synthesized answer.');
});

test('workers ai client rejects errors and empty responses', async () => {
  for (const resp of [
    new Response('upstream error', { status: 502 }),
    Response.json({ success: false }),
    Response.json({ success: true, result: {} }),
  ]) {
    await assert.rejects(new WorkersAiClient('a', 'b', '@cf/test', async () => resp).generate([]));
  }
});

test('ai search chat client executes chat completions endpoint and returns message', async () => {
  const client = new AiSearchChatClient('acc1', 'inst1', 'tok1', 'default', async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/acc1/ai-search/namespaces/default/instances/inst1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer tok1');
    return Response.json({
      choices: [{ message: { content: 'Native AI Search response' } }],
    });
  });

  const answer = await client.generate([{ role: 'user', content: 'test' }]);
  assert.equal(answer, 'Native AI Search response');

  // Rejection handling
  await assert.rejects(new AiSearchChatClient('a', 'b', 'c', 'default', async () => new Response('err', { status: 500 })).generate([]));
});

test('ask service synthesizes grounded answer with citations and handles empty results', async () => {
  const mockSearch = {
    search: async () => ({
      query: 'what is price?',
      results: [
        { id: 'c1', score: 0.9, text: 'Price is $10/mo', jobId: 'job1', title: 'Pricing', url: 'https://ex.com/p' },
      ],
    }),
  };

  const askService = new AskService(
    { get: (k) => (k === 'CLOUDFLARE_ACCOUNT_ID' ? 'acc' : k === 'CLOUDFLARE_API_TOKEN' ? 'tok' : undefined) },
    mockSearch,
  );

  // Mock WorkersAiClient prototype
  const originalGenerate = WorkersAiClient.prototype.generate;
  WorkersAiClient.prototype.generate = async function (messages) {
    assert.match(messages[1].content, /Price is \$10\/mo/);
    return 'The price is $10/mo [1].';
  };

  try {
    const res = await askService.ask('what is price?', 'alice');
    assert.equal(res.answer, 'The price is $10/mo [1].');
    assert.equal(res.citations.length, 1);
    assert.equal(res.citations[0].url, 'https://ex.com/p');

    // Empty search result handling
    const emptySearch = { search: async () => ({ query: 'q', results: [] }) };
    const emptyAskService = new AskService(
      { get: (k) => (k === 'CLOUDFLARE_ACCOUNT_ID' ? 'acc' : k === 'CLOUDFLARE_API_TOKEN' ? 'tok' : undefined) },
      emptySearch,
    );
    const emptyRes = await emptyAskService.ask('q', 'alice');
    assert.match(emptyRes.answer, /couldn't find any relevant/i);
    assert.equal(emptyRes.citations.length, 0);
  } finally {
    WorkersAiClient.prototype.generate = originalGenerate;
  }
});

test('ask controller supports authenticated user and operator with ownerId', async () => {
  const mockAsk = {
    ask: async (q, owner) => ({ question: q, answer: `Answer for ${owner}`, citations: [] }),
  };
  const mockSearch = {
    search: async (q, owner) => ({ query: q, results: [] }),
  };

  const controller = new SearchController(mockSearch, mockAsk);

  // User session
  const userRes = await controller.ask({ question: 'hello' }, { user: { id: 'user-123', email: 'u@ex.com' } });
  assert.equal(userRes.answer, 'Answer for user-123');

  // Operator with explicit ownerId
  const opRes = await controller.ask({ question: 'hello', ownerId: 'op-target' }, { isOperator: true });
  assert.equal(opRes.answer, 'Answer for op-target');

  // Unauthenticated throws 401
  assert.throws(() => controller.ask({ question: 'hello' }, {}), (e) => e.getStatus() === 401);
});

test('ask dto validation checks length and empty strings', async () => {
  assert.equal(plainToInstance(AskDto, { question: '  what is this?  ' }).question, 'what is this?');
  for (const q of [' ', 'x'.repeat(1001), 123]) {
    assert.ok((await validate(plainToInstance(AskDto, { question: q }))).length);
  }
});
