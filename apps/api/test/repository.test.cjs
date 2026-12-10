const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JobsRepository } = require('../dist/jobs/repository');

/** A fake pool; `running` says whether the job's completing UPDATE finds it still running. */
function fakePool(running = true) {
  const queries = [];
  const client = {
    query: async (sql, params) => {
      queries.push([sql.trim().split(/\s+/)[0], params]);
      return sql.trim().startsWith('UPDATE') ? { rowCount: running ? 1 : 0, rows: [] } : { rows: [] };
    },
    release: () => {},
  };
  return { queries, pool: { connect: async () => client } };
}

test("completion stores the size and the owner's pages in one transaction, without NUL characters", async () => {
  const { queries, pool } = fakePool();
  const done = await new JobsRepository(pool).markCompleted('job', 'alice', {
    sizeBytes: 3,
    title: 'Si\u0000te',
    warning: 'w\u0000',
    pages: [{ url: 'https://ex.com/\u0000', title: 'T\u0000itle', markdown: 'a\u0000b' }],
  });
  assert.equal(done, true);
  assert.deepEqual(
    queries.map(([verb]) => verb),
    ['BEGIN', 'SET', 'UPDATE', 'INSERT', 'COMMIT'],
  );
  // page_count is the stored pages; page_total defaults to it outside crawls.
  assert.deepEqual(queries[2][1], ['job', 3, 'Site', 1, 1, 'w']);
  assert.deepEqual(queries[3][1], ['job', 'alice', ['https://ex.com/'], ['Title'], ['ab']]);
});

test('a job that is no longer running stores nothing', async () => {
  const { queries, pool } = fakePool(false);
  const done = await new JobsRepository(pool).markCompleted('job', 'alice', {
    sizeBytes: 1,
    pages: [{ url: 'u', title: 't', markdown: 'm' }],
  });
  assert.equal(done, false);
  assert.deepEqual(
    queries.map(([verb]) => verb),
    ['BEGIN', 'SET', 'UPDATE', 'ROLLBACK'],
  );
});
