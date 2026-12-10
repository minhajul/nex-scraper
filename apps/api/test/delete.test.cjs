const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { JobsRepository } = require('../dist/jobs/repository');
const { ScrapeController } = require('../dist/scrape/scrape.controller');

/** A fake pool: `job` is what the locked SELECT finds, `others` whether another job shares its file. */
function fakePool(job, others = false) {
  const statements = [];
  const client = {
    query: async (sql, params) => {
      statements.push([sql.trim().split(/\s+/)[0], sql, params]);
      if (sql.includes('FOR UPDATE')) return { rows: job ? [job] : [] };
      if (sql.includes('EXISTS')) return { rows: [{ used: others }] };
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  };
  return { statements, pool: { connect: async () => client } };
}

test('deleting a job locks it, removes it and reports whether its file is shared', async () => {
  const { statements, pool } = fakePool({ status: 'completed', file_key: 'uploads/a/x/f.pdf' }, true);
  assert.deepEqual(await new JobsRepository(pool).deleteJob('job', 'alice'), {
    deleted: true,
    fileKey: 'uploads/a/x/f.pdf',
    fileInUse: true,
  });
  assert.deepEqual(
    statements.map(([verb]) => verb),
    ['BEGIN', 'SELECT', 'DELETE', 'SELECT', 'COMMIT'],
  );
  assert.deepEqual(statements[1][2], ['job', 'alice']);
  assert.match(statements[1][1], /owner_id = \$2 FOR UPDATE/);
});

test('running and unknown jobs are not deleted', async () => {
  const running = fakePool({ status: 'running', file_key: null });
  assert.deepEqual(await new JobsRepository(running.pool).deleteJob('job', 'alice'), {
    deleted: false,
    status: 'running',
  });
  assert.ok(!running.statements.some(([verb]) => verb === 'DELETE'));
  assert.ok(running.statements.some(([verb]) => verb === 'ROLLBACK'));
  assert.equal(await new JobsRepository(fakePool(null).pool).deleteJob('job', 'bob'), null);
});

function controller(result) {
  const deleted = [];
  const calls = [];
  const jobs = {
    deleteJob: async (id, owner) => {
      calls.push([id, owner]);
      return result;
    },
  };
  const storage = {
    delete: async (key) => {
      if (key === 'fail') throw new Error('RustFS down');
      deleted.push(key);
    },
  };
  return { deleted, calls, controller: new ScrapeController(jobs, { get: () => storage }) };
}

test("DELETE removes an upload's file only when no other job uses it", async () => {
  const own = controller({ deleted: true, fileKey: 'uploads/a/x/f.pdf', fileInUse: false });
  await own.controller.remove('job', { user: { id: 'alice' } });
  assert.deepEqual(own.calls, [['job', 'alice']]);
  assert.deepEqual(own.deleted, ['uploads/a/x/f.pdf']);

  const shared = controller({ deleted: true, fileKey: 'uploads/a/x/f.pdf', fileInUse: true });
  await shared.controller.remove('job', { user: { id: 'alice' } });
  assert.deepEqual(shared.deleted, []);

  // The scrape is gone either way; a file that can't be removed is only logged.
  await controller({ deleted: true, fileKey: 'fail', fileInUse: false }).controller.remove('job', {
    user: { id: 'alice' },
  });
});

test('DELETE reports unknown and running scrapes', async () => {
  await assert.rejects(
    controller(null).controller.remove('job', { user: { id: 'alice' } }),
    (e) => e.getStatus() === 404,
  );
  await assert.rejects(
    controller({ deleted: false, status: 'running' }).controller.remove('job', { user: { id: 'alice' } }),
    (e) => e.getStatus() === 409 && /still running/.test(e.message),
  );
});
