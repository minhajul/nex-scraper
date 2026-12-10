const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseError } = require('pg');
const { ChatsService, MAX_CHAT_TURNS } = require('../dist/search/chats.service');
const { ASK_LIMIT_PER_HOUR } = require('../dist/search/ask-limit');
const { fakeRateLimitTable } = require('./helpers.cjs');

const answer = (question, extra = {}) => ({
  question,
  answer: `A: ${question}`,
  citations: [{ number: 1, id: '7' }],
  sourceIds: ['7'],
  ...extra,
});
const now = new Date('2026-11-19T10:00:00Z');

/** A fake pool that records statements and answers chat lookups from `chat`. */
function fakeDb({ chat = null, turns = [], failInsert } = {}) {
  const statements = [];
  const run = async (sql, params = []) => {
    const verb = sql.trim().split(/\s+/)[0];
    statements.push([verb, sql, params]);
    if (failInsert && verb === 'INSERT' && sql.includes('chat_turns')) throw failInsert;
    if (sql.includes('INSERT INTO chats')) return { rows: [{ id: 'new-chat' }] };
    if (sql.includes('FROM chats c')) return { rows: chat ? [chat] : [] };
    if (sql.includes('FROM chat_turns')) return { rows: turns };
    return { rows: [], rowCount: 1 };
  };
  const pool = { query: run, connect: async () => ({ query: run, release: () => {} }) };
  return { statements, pool };
}

const chatRow = (extra = {}) => ({
  id: 'c1',
  title: 'Q1',
  job_id: null,
  job_title: null,
  turn_count: 1,
  created_at: now,
  updated_at: now,
  ...extra,
});
const turnRow = (q) => ({ question: q, answer: `A: ${q}`, citations: [], source_ids: ['7'], created_at: now });

test('a first question starts a chat, saved with its answer in one transaction', async () => {
  const { statements, pool } = fakeDb();
  const asks = [];
  const service = new ChatsService(
    { pool, getJob: async () => ({ id: 'job' }) },
    {
      ask: async (...args) => {
        asks.push(args);
        return answer('What is it?\nMore detail');
      },
    },
  );
  const res = await service.ask('What is it?\nMore detail', 'alice', { jobId: 'job' });
  assert.equal(res.chatId, 'new-chat');
  const [[question, owner, { beforeAnswer, ...options }]] = asks;
  assert.deepEqual(
    [question, owner, options],
    ['What is it?\nMore detail', 'alice', { topK: undefined, history: [], jobId: 'job', signal: undefined }],
  );
  assert.equal(typeof beforeAnswer, 'function');
  assert.deepEqual(
    statements.map(([verb]) => verb),
    ['BEGIN', 'INSERT', 'INSERT', 'COMMIT'],
  );
  assert.deepEqual(statements[1][2], ['alice', 'job', 'What is it?']);
  assert.deepEqual(statements[2][2].slice(0, 2), ['new-chat', 0]);
});

test("a new chat about another user's scrape is refused before asking", async () => {
  const { pool } = fakeDb();
  const service = new ChatsService(
    { pool, getJob: async () => null },
    { ask: async () => assert.fail('should not ask') },
  );
  await assert.rejects(service.ask('q', 'alice', { jobId: 'someone-elses' }), (e) => e.getStatus() === 404);
});

test("a follow-up replays the saved turns with the chat's own scope and appends the answer", async () => {
  const { statements, pool } = fakeDb({
    chat: chatRow({ job_id: 'job', turn_count: 2 }),
    turns: [turnRow('Q1'), turnRow('Q2')],
  });
  const asks = [];
  const service = new ChatsService(
    { pool },
    {
      ask: async (...args) => {
        asks.push(args);
        return answer('Q3');
      },
    },
  );
  const res = await service.ask('Q3', 'alice', { chatId: 'c1', jobId: 'ignored' });
  assert.equal(res.chatId, 'c1');
  assert.deepEqual(asks[0][2].history, [
    { question: 'Q1', answer: 'A: Q1', sourceIds: ['7'] },
    { question: 'Q2', answer: 'A: Q2', sourceIds: ['7'] },
  ]);
  assert.equal(asks[0][2].jobId, 'job');
  const insert = statements.find(([verb, sql]) => verb === 'INSERT' && sql.includes('chat_turns'));
  assert.deepEqual(insert[2].slice(0, 3), ['c1', 2, 'Q3']);
  assert.ok(statements.some(([verb, sql]) => verb === 'UPDATE' && sql.includes('updated_at')));
});

test('unknown chats, full chats and concurrent questions are refused', async () => {
  const notFound = new ChatsService({ pool: fakeDb().pool }, { ask: async () => assert.fail() });
  await assert.rejects(notFound.ask('q', 'alice', { chatId: 'missing' }), (e) => e.getStatus() === 404);

  const full = fakeDb({ chat: chatRow(), turns: Array.from({ length: MAX_CHAT_TURNS }, (_, i) => turnRow(`Q${i}`)) });
  await assert.rejects(
    new ChatsService({ pool: full.pool }, { ask: async () => assert.fail() }).ask('q', 'alice', { chatId: 'c1' }),
    (e) => e.getStatus() === 409 && /Start a new chat/.test(e.message),
  );

  const duplicate = new DatabaseError('duplicate key', 1, 'error');
  duplicate.code = '23505';
  const raced = fakeDb({ chat: chatRow(), turns: [turnRow('Q1')], failInsert: duplicate });
  await assert.rejects(
    new ChatsService({ pool: raced.pool }, { ask: async () => answer('Q2') }).ask('Q2', 'alice', { chatId: 'c1' }),
    (e) => e.getStatus() === 409,
  );
  assert.ok(raced.statements.some(([verb]) => verb === 'ROLLBACK'));
});

test('chats are listed, opened and deleted only for their owner', async () => {
  const { statements, pool } = fakeDb({
    chat: chatRow({ job_id: 'job', job_title: 'Genofax' }),
    turns: [turnRow('Q1')],
  });
  const service = new ChatsService({ pool }, {});
  const list = await service.list('alice', 20, 0);
  assert.equal(list[0].jobTitle, 'Genofax');
  assert.match(statements[0][1], /WHERE c\.owner_id = \$1/);
  const chat = await service.get('alice', 'c1');
  assert.deepEqual(
    chat.turns.map((t) => t.question),
    ['Q1'],
  );
  assert.deepEqual(statements[1][2], ['c1', 'alice']);
  await service.delete('alice', 'c1');
  assert.deepEqual(statements.at(-1)[2], ['c1', 'alice']);

  const none = new ChatsService({ pool: { query: async () => ({ rows: [], rowCount: 0 }) } }, {});
  assert.equal(await none.get('bob', 'c1'), null);
  await assert.rejects(none.delete('bob', 'c1'), (e) => e.getStatus() === 404);
});

test("a question that goes to Claude counts against the asker's hourly limit", async () => {
  const { pool: limits, clock, rows } = fakeRateLimitTable();
  const pool = {
    query: limits.query,
    connect: async () => ({ query: async () => ({ rows: [{ id: 'new-chat' }] }), release: () => {} }),
  };
  let asked = 0;
  const service = new ChatsService(
    { pool },
    {
      ask: async (question, _owner, options) => {
        await options.beforeAnswer();
        asked++;
        return answer(question);
      },
    },
  );
  const overLimit = (e) =>
    e.getStatus() === 429 && e.message === "You've asked a lot of questions this hour. Try again later.";

  // Questions sent at once can't get past the limit.
  const results = await Promise.allSettled(
    Array.from({ length: ASK_LIMIT_PER_HOUR + 5 }, (_, i) => service.ask(`Q${i}`, 'alice')),
  );
  assert.equal(asked, ASK_LIMIT_PER_HOUR);
  assert.equal(results.filter((r) => r.status === 'rejected' && overLimit(r.reason)).length, 5);
  assert.equal(rows.get('ask:alice').attempts, ASK_LIMIT_PER_HOUR);
  // Each asker has their own hour.
  await service.ask('Q', 'bob');

  clock.now += 60 * 60_000 - 1;
  await assert.rejects(service.ask('Q', 'alice'), overLimit);
  clock.now += 2;
  await service.ask('Q', 'alice');
  assert.equal(rows.get('ask:alice').attempts, 1);
});

test('a question whose asker disconnected saves nothing', async () => {
  const { statements, pool } = fakeDb({ chat: chatRow(), turns: [turnRow('Q1')] });
  const asker = new AbortController();
  const signals = [];
  const service = new ChatsService(
    { pool, getJob: async () => ({ id: 'job' }) },
    {
      ask: async (question, _owner, options) => {
        signals.push(options.signal);
        // The asker leaves just as the answer arrives.
        asker.abort();
        return answer(question);
      },
    },
  );
  for (const options of [{}, { chatId: 'c1' }]) {
    await assert.rejects(
      service.ask('Q2', 'alice', { ...options, signal: asker.signal }),
      (e) => e.getStatus() === 499,
    );
  }
  assert.deepEqual(signals, [asker.signal, asker.signal]);
  assert.ok(!statements.some(([verb]) => verb === 'INSERT' || verb === 'BEGIN'));
});
