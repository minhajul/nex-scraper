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
  return { queries, pool: { connect: async () => client, query: client.query } };
}

/** A pool whose queries are recorded in full and answered by `respond`. */
function recordingPool(respond = () => ({ rows: [], rowCount: 0 })) {
  const queries = [];
  return {
    queries,
    pool: {
      query: async (sql, params) => {
        queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return respond(sql, params);
      },
    },
  };
}

test("completion stores the size and the owner's pages in one transaction, without NUL characters", async () => {
  const { queries, pool } = fakePool();
  const done = await new JobsRepository(pool).markCompleted('job', 'alice', 1, {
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
  // The last parameter is the attempt that claimed the job.
  assert.deepEqual(queries[2][1], ['job', 3, 'Site', 1, 1, 'w', 1]);
  assert.deepEqual(queries[3][1], ['job', 'alice', ['https://ex.com/'], ['Title'], ['ab']]);
});

test('a job that is no longer running stores nothing', async () => {
  const { queries, pool } = fakePool(false);
  const done = await new JobsRepository(pool).markCompleted('job', 'alice', 1, {
    sizeBytes: 1,
    pages: [{ url: 'u', title: 't', markdown: 'm' }],
  });
  assert.equal(done, false);
  assert.deepEqual(
    queries.map(([verb]) => verb),
    ['BEGIN', 'SET', 'UPDATE', 'ROLLBACK'],
  );
});

test('completion, failure and progress only reach the job on the attempt that claimed it', async () => {
  const { queries, pool } = recordingPool(() => ({ rows: [], rowCount: 1 }));
  const repository = new JobsRepository(pool);
  assert.equal(await repository.markFailed('job', 2, 'boom'), true);
  await repository.updateCrawlProgress('job', 2, 5);
  for (const { sql } of queries) assert.match(sql, /WHERE id = \$1 AND status = 'running' AND attempts = \$3$/);
  assert.deepEqual(
    queries.map((q) => q.params),
    [
      ['job', 'boom', 2],
      ['job', 5, 2],
    ],
  );
});

test('the reaper requeues an interrupted job with attempts left and fails one interrupted twice', async () => {
  const { queries, pool } = recordingPool((sql) => ({
    rows: [{ id: sql.includes("'queued'") ? 'cut-by-deploy' : 'keeps-crashing' }],
  }));
  const reaped = await new JobsRepository(pool).reapStaleRunning();
  assert.deepEqual(reaped, { requeued: ['cut-by-deploy'], failed: ['keeps-crashing'] });
  const [requeue, fail] = queries;
  // Stale after 210s; two attempts in all (claimNextJob counts each run).
  for (const { sql, params } of queries) {
    assert.deepEqual(params, [210, 2]);
    assert.match(sql, /WHERE status = 'running' AND updated_at < now\(\) - \(\$1 \* interval '1 second'\)/);
    assert.match(sql, /RETURNING id$/);
  }
  // A requeued job starts clean: no error, no finish time, no progress from the cut run.
  assert.match(
    requeue.sql,
    /SET status = 'queued', error = NULL, finished_at = NULL, page_count = 0, updated_at = now\(\) WHERE .* AND attempts < \$2 /,
  );
  assert.match(fail.sql, /SET status = 'failed', error = 'Interrupted ' \|\| attempts \|\| ' times/);
  assert.match(fail.sql, /finished_at = now\(\), updated_at = now\(\) WHERE .* AND attempts >= \$2 /);
});

test('pages are inserted only inside the completing transaction and never twice', async () => {
  const { queries, pool } = fakePool();
  const sql = [];
  const connect = pool.connect;
  pool.connect = async () => {
    const client = await connect();
    const query = client.query;
    return {
      ...client,
      query: async (text, params) => {
        sql.push(text.replace(/\s+/g, ' ').trim());
        return query(text, params);
      },
    };
  };
  await new JobsRepository(pool).markCompleted('job', 'alice', 1, {
    sizeBytes: 1,
    pages: [{ url: 'u', title: 't', markdown: 'm' }],
  });
  assert.equal(queries[3][0], 'INSERT');
  assert.match(sql[3], /ON CONFLICT \(job_id, position\) DO NOTHING$/);
});
