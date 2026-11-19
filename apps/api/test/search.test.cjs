const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { SearchClient } = require('../dist/search/search.client');
const { SearchService } = require('../dist/search/search.service');
const { ClaudeAnswerClient } = require('../dist/search/llm.client');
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

function fakeAnthropic(handler) {
  return { beta: { messages: { create: async params => handler(params) } } };
}

test('claude answer client sends the grounded prompt and returns the text answer', async () => {
  let sent;
  const client = new ClaudeAnswerClient(fakeAnthropic(params => {
    sent = params;
    return { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: ' The price is $10/mo [1]. ' }] };
  }));
  const answer = await client.generate({ system: 'system prompt', prompt: 'user prompt' });
  assert.equal(answer, 'The price is $10/mo [1].');
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.system, 'system prompt');
  assert.deepEqual(sent.messages, [{ role: 'user', content: 'user prompt' }]);
  assert.deepEqual(sent.output_config, { effort: 'medium' });
  assert.equal(sent.fallbacks, 'default');
  assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(sent.temperature, undefined);
});

test('claude answer client only requests fallbacks on models that support them', async () => {
  let sent;
  const client = new ClaudeAnswerClient(fakeAnthropic(params => {
    sent = params;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] };
  }), 'claude-haiku-5-5');
  await client.generate({ system: 's', prompt: 'p' });
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.equal(sent.fallbacks, undefined);
  assert.equal(sent.betas, undefined);
});

test('claude answer client rejects refusals and empty answers', async () => {
  for (const response of [
    { stop_reason: 'refusal', content: [] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: '   ' }] },
  ]) {
    await assert.rejects(new ClaudeAnswerClient(fakeAnthropic(() => response)).generate({ system: 's', prompt: 'p' }));
  }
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

  const config = { get: (k) => (k === 'ANTHROPIC_API_KEY' ? 'sk-test' : undefined) };
  const askService = new AskService(config, mockSearch);

  const originalGenerate = ClaudeAnswerClient.prototype.generate;
  ClaudeAnswerClient.prototype.generate = async function ({ system, prompt }) {
    assert.match(system, /ONLY the provided references/);
    assert.match(prompt, /Price is \$10\/mo/);
    return 'The price is $10/mo [1].';
  };

  try {
    const res = await askService.ask('what is price?', 'alice');
    assert.equal(res.answer, 'The price is $10/mo [1].');
    assert.equal(res.citations.length, 1);
    assert.equal(res.citations[0].url, 'https://ex.com/p');

    // Empty search result handling
    const emptySearch = { search: async () => ({ query: 'q', results: [] }) };
    const emptyAskService = new AskService(config, emptySearch);
    const emptyRes = await emptyAskService.ask('q', 'alice');
    assert.match(emptyRes.answer, /couldn't find any relevant/i);
    assert.equal(emptyRes.citations.length, 0);
  } finally {
    ClaudeAnswerClient.prototype.generate = originalGenerate;
  }
});

test('ask service reports Q&A as unavailable without an Anthropic API key', async () => {
  const askService = new AskService({ get: () => undefined }, { search: async () => assert.fail('search should not run') });
  await assert.rejects(askService.ask('q', 'alice'), e => e.getStatus() === 503 && /ANTHROPIC_API_KEY/.test(e.message));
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
