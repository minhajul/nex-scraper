const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { SearchService } = require('../dist/search/search.service');
const { ClaudeAnswerClient } = require('../dist/search/llm.client');
const { AskService } = require('../dist/search/ask.service');
const { SearchController, SearchDto, AskDto } = require('../dist/search/search.controller');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');

function fakePool(rows, check = () => {}) {
  return { pool: { query: async (sql, params) => { check(sql, params); return { rows }; } } };
}

test('search ranks the owner\'s completed pages with Postgres full-text search', async () => {
  const service = new SearchService(fakePool(
    [{ id: '7', job_id: 'job', title: 'Pricing', url: 'https://example.com/p', score: '0.42', text: 'Plans start at <b>$10</b>' }],
    (sql, params) => {
      assert.match(sql, /p\.owner_id = \$1 AND p\.search @@ q\.query/);
      assert.match(sql, /j\.status = 'completed'/);
      assert.match(sql, /to_tsvector\('english', \$2\)/);
      assert.deepEqual(params, ['alice', 'pricing plans', 20]);
    },
  ));
  assert.deepEqual(await service.search('pricing plans', 'alice'), { query: 'pricing plans', results: [
    { id: '7', score: 0.42, text: 'Plans start at <b>$10</b>', jobId: 'job', title: 'Pricing', url: 'https://example.com/p' },
  ] });
});

test('search failures are reported without database details', async () => {
  const service = new SearchService({ pool: { query: async () => { throw new Error('relation "pages" secret detail'); } } });
  await assert.rejects(service.search('q', 'alice'), e => e.getStatus() === 503 && !/secret/.test(e.message));
  assert.throws(() => new SearchController(service).search({ query: 'q' }, {}), e => e.getStatus() === 401);
});

test('query validation trims input and rejects blank, long and non-string queries', async () => {
  assert.equal(plainToInstance(SearchDto, { query: '  pricing  ' }).query, 'pricing');
  for (const query of ['   ', 'x'.repeat(1001), 42]) {
    assert.ok((await validate(plainToInstance(SearchDto, { query }))).length);
  }
});

function fakeAnthropic(handler) {
  return { beta: { messages: { stream: (params, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    return { finalMessage: async () => handler(params) };
  } } } };
}

const SOURCES = [
  { title: 'Pricing', url: 'https://ex.com/p', markdown: 'Price is $10/mo' },
  { title: 'Shipping', url: 'https://ex.com/s', markdown: 'Kits ship in 3 days' },
];

test('claude answer client sends whole pages as cited documents and numbers the citations', async () => {
  let sent;
  const client = new ClaudeAnswerClient(fakeAnthropic(params => {
    sent = params;
    return { stop_reason: 'end_turn', content: [
      { type: 'thinking', thinking: '' },
      { type: 'text', text: 'It costs $10 a month', citations: [{ type: 'char_location', document_index: 0, cited_text: 'Price is $10/mo ' }] },
      { type: 'text', text: ' and ships in 3 days.', citations: [{ type: 'char_location', document_index: 1, cited_text: 'Kits ship in 3 days' }] },
    ] };
  }));
  const answer = await client.generate({ system: 'system prompt', question: 'Price and shipping?', sources: SOURCES });
  assert.equal(answer.text, 'It costs $10 a month[1] and ships in 3 days.[2]');
  assert.deepEqual([...answer.quotes], [[0, 'Price is $10/mo'], [1, 'Kits ship in 3 days']]);
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.system, 'system prompt');
  const [doc, , question] = sent.messages[0].content;
  assert.deepEqual(doc, { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'Price is $10/mo' },
    title: 'Pricing', context: 'URL: https://ex.com/p', citations: { enabled: true } });
  assert.deepEqual(question, { type: 'text', text: 'Price and shipping?' });
  assert.deepEqual(sent.output_config, { effort: 'medium' });
  assert.equal(sent.fallbacks, 'default');
  assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
});

test('claude answer client only requests fallbacks on models that support them', async () => {
  let sent;
  const client = new ClaudeAnswerClient(fakeAnthropic(params => {
    sent = params;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] };
  }), 'claude-haiku-5-5');
  await client.generate({ system: 's', question: 'q', sources: SOURCES });
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.equal(sent.fallbacks, undefined);
  assert.equal(sent.betas, undefined);
  assert.deepEqual(sent.output_config, { effort: 'medium' });
});

test('claude answer client leaves out effort for models that reject it', async () => {
  for (const model of ['claude-haiku-4-5', 'claude-sonnet-4-5']) {
    let sent;
    await new ClaudeAnswerClient(fakeAnthropic(params => {
      sent = params;
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] };
    }), model).generate({ system: 's', question: 'q', sources: SOURCES });
    assert.equal(sent.output_config, undefined, model);
  }
});

test('claude answer client marks an answer cut off at the length limit', async () => {
  const answer = await new ClaudeAnswerClient(fakeAnthropic(() => ({
    stop_reason: 'max_tokens', content: [{ type: 'text', text: 'The first part' }],
  }))).generate({ system: 's', question: 'q', sources: SOURCES });
  assert.match(answer.text, /^The first part\n\n\(This answer was cut off/);
});

test('claude answer client rejects refusals and empty answers', async () => {
  for (const response of [
    { stop_reason: 'refusal', content: [] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: '   ' }] },
  ]) {
    await assert.rejects(new ClaudeAnswerClient(fakeAnthropic(() => response)).generate({ system: 's', question: 'q', sources: SOURCES }));
  }
});

test('ask service answers from matching pages and returns quoted citations', async () => {
  const pages = [
    { id: '1', jobId: 'job1', title: 'Pricing', url: 'https://ex.com/p', text: 'Price is <b>$10</b>/mo', markdown: 'Price is $10/mo', score: 0.9 },
    { id: '2', jobId: 'job1', title: 'About', url: 'https://ex.com/a', text: 'About us', markdown: 'About us', score: 0.2 },
  ];
  const config = { get: (k) => (k === 'ANTHROPIC_API_KEY' ? 'sk-test' : undefined) };
  const askService = new AskService(config, { matchPages: async (q, owner, limit) => {
    assert.deepEqual([q, owner, limit], ['what is price?', 'alice', 5]);
    return pages;
  } });

  const originalGenerate = ClaudeAnswerClient.prototype.generate;
  ClaudeAnswerClient.prototype.generate = async function ({ system, question, sources }) {
    assert.match(system, /Answer only from those documents/);
    assert.equal(question, 'what is price?');
    assert.deepEqual(sources.map(s => s.markdown), ['Price is $10/mo', 'About us']);
    return { text: 'The price is $10/mo.[1]', quotes: new Map([[0, 'Price is $10/mo']]) };
  };
  try {
    const res = await askService.ask('what is price?', 'alice');
    assert.equal(res.answer, 'The price is $10/mo.[1]');
    assert.deepEqual(res.citations.map(c => [c.id, c.url, c.text]), [
      ['1', 'https://ex.com/p', 'Price is $10/mo'],
      ['2', 'https://ex.com/a', 'About us'],
    ]);

    const empty = await new AskService(config, { matchPages: async () => [] }).ask('q', 'alice');
    assert.match(empty.answer, /couldn't find anything/i);
    assert.equal(empty.citations.length, 0);
  } finally {
    ClaudeAnswerClient.prototype.generate = originalGenerate;
  }
});

test('ask service keeps page text within its budget and marks a shortened page', async () => {
  const big = n => ({ id: String(n), jobId: 'j', title: 'T', url: 'https://ex.com/' + n, text: '', score: 1, markdown: 'x'.repeat(200_000) });
  const config = { get: (k) => (k === 'ANTHROPIC_API_KEY' ? 'sk-test' : undefined) };
  const seen = [];
  const originalGenerate = ClaudeAnswerClient.prototype.generate;
  ClaudeAnswerClient.prototype.generate = async ({ sources }) => { seen.push(sources); return { text: 'ok', quotes: new Map() }; };
  try {
    await new AskService(config, { matchPages: async () => [big(1), big(2)] }).ask('q', 'alice');
    assert.equal(seen[0].length, 1);
    const huge = { ...big(3), markdown: 'y'.repeat(400_000) };
    await new AskService(config, { matchPages: async () => [huge] }).ask('q', 'alice');
    assert.equal(seen[1].length, 1);
    assert.ok(seen[1][0].markdown.startsWith('y'.repeat(300_000)));
    assert.match(seen[1][0].markdown, /100000 characters, was left out/);
    // CJK text is 3 bytes per character, so 120k characters (360 KB) is over the budget.
    const cjk = { ...big(4), markdown: '中'.repeat(120_000) };
    await new AskService(config, { matchPages: async () => [cjk, big(5)] }).ask('q', 'alice');
    assert.equal(seen[2].length, 1);
    assert.ok(seen[2][0].markdown.startsWith('中'.repeat(100_000)));
    assert.ok(!seen[2][0].markdown.includes('\uFFFD'));
    assert.match(seen[2][0].markdown, /20000 characters, was left out/);
  } finally {
    ClaudeAnswerClient.prototype.generate = originalGenerate;
  }
});

test('ask service reports Q&A as unavailable without an Anthropic API key', async () => {
  const askService = new AskService({ get: () => undefined }, { matchPages: async () => assert.fail('search should not run') });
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
