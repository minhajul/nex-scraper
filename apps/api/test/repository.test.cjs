const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JobsRepository } = require('../dist/jobs/repository');

function fakePool(ownerId) {
  const queries = [];
  const client = {
    query: async (sql, params) => {
      queries.push([sql.trim().split(/\s+/)[0], params]);
      return sql.includes('RETURNING owner_id') ? { rowCount: 1, rows: [{ owner_id: ownerId }] } : { rows: [] };
    },
    release: () => {},
  };
  return { queries, pool: { connect: async () => client } };
}

test('completion stores the Markdown and the owner\'s pages in one transaction, without NUL characters', async () => {
  const { queries, pool } = fakePool('alice');
  const done = await new JobsRepository(pool).markCompleted('job', {
    markdown: '# A\u0000B', title: 'Si\u0000te', warning: 'w\u0000', pageCount: 1, pageTotal: 1,
    pages: [{ url: 'https://ex.com/\u0000', title: 'T\u0000itle', markdown: 'a\u0000b' }],
  });
  assert.equal(done, true);
  assert.deepEqual(queries.map(([verb]) => verb), ['BEGIN', 'SET', 'UPDATE', 'INSERT', 'COMMIT']);
  assert.deepEqual(queries[2][1], ['job', '# AB', 'Site', 1, 1, 'w']);
  assert.deepEqual(queries[3][1], ['job', 'alice', ['https://ex.com/'], ['Title'], ['ab']]);
});

test('jobs without an owner store Markdown but no searchable pages', async () => {
  const { queries, pool } = fakePool(null);
  await new JobsRepository(pool).markCompleted('job', { markdown: '# A', pages: [{ url: 'u', title: 't', markdown: 'm' }] });
  assert.deepEqual(queries.map(([verb]) => verb), ['BEGIN', 'SET', 'UPDATE', 'COMMIT']);
});

test('empty pages are not stored for search', async () => {
  const { queries, pool } = fakePool('alice');
  await new JobsRepository(pool).markCompleted('job', { markdown: '# A', pages: [
    { url: 'https://ex.com/a', title: 'A', markdown: 'text' },
    { url: 'https://ex.com/empty', title: 'Empty', markdown: '  ' },
  ] });
  const insert = queries.find(([verb]) => verb === 'INSERT');
  assert.deepEqual(insert[1].slice(2), [['https://ex.com/a'], ['A'], ['text']]);
});
