// Exercise the production service against real PostgreSQL/pg-boss. Fault
// injection wraps send only; record inserts and rollback remain real SQL.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
require('reflect-metadata');
const { ConfigService } = require('@nestjs/config');
const { JobsService } = require('./dist/scrape/jobs.service');
const { SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS } = require('./dist/jobs/policy');

const service = new JobsService(new ConfigService({ DATABASE_URL: process.env.E2E_DATABASE_URL }));
try {
  await service.onModuleInit();
  const send = service.runtime.boss.send.bind(service.runtime.boss);
  const repository = service.runtime.repository;
  let capturedId;
  let messageId;
  let mode = 'success';
  service.runtime.boss.send = async (name, data, options) => {
    capturedId = data.jobId;
    if (mode === 'before-insert') throw new Error('injected publication failure');
    const own = await options.db.executeSql('SELECT id FROM jobs WHERE id = $1', [capturedId]);
    assert.equal(own.rows.length, 1, 'transaction client sees the domain row');
    assert.equal(await repository.getJobById(capturedId), null, 'other connections cannot see the uncommitted row');
    messageId = await send(name, data, options);
    assert.ok(messageId);
    assert.equal((await service.runtime.boss.findJobs(name, { id: messageId })).length, 0,
      'worker-side connection cannot see the uncommitted queue message');
    if (mode === 'after-insert') throw new Error('injected failure after both inserts');
    if (mode === 'null-result') return null;
    return messageId;
  };

  const job = await service.enqueueScrape('https://example.com/atomic-success');
  assert.equal(job.id, capturedId);
  assert.ok(await repository.getJobById(job.id));
  const messages = await service.runtime.boss.findJobs(SCRAPE_QUEUE, { data: { jobId: job.id } });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, messageId);
  console.log('  PASS  success commits one domain row and one queue message, invisible before commit');

  for (mode of ['before-insert', 'after-insert', 'null-result']) {
    await assert.rejects(service.enqueueScrape(`https://example.com/atomic-${mode}`), error => {
      assert.equal(error.getStatus(), 502);
      assert.equal(error.message, 'Failed to enqueue scrape job');
      return true;
    });
    assert.equal(await repository.getJobById(capturedId), null);
    assert.equal((await service.runtime.boss.findJobs(SCRAPE_QUEUE, { data: { jobId: capturedId } })).length, 0);
    assert.equal(service.runtime.pool.idleCount, service.runtime.pool.totalCount, 'transaction client is released');
    console.log(`  PASS  ${mode} rolls back both records and releases the connection`);
  }
  service.runtime.boss.send = send;

  // Abruptly discard a connection after both writes without COMMIT/ROLLBACK.
  // PostgreSQL must roll back just as it does when an API process disconnects.
  const client = await service.runtime.pool.connect();
  let lostJob;
  let backendPid;
  try {
    await client.query('BEGIN');
    backendPid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    lostJob = await repository.createJob('https://example.com/atomic-disconnect', client);
    assert.ok(await send(SCRAPE_QUEUE, { jobId: lostJob.id }, {
      ...SCRAPE_QUEUE_OPTIONS, db: { executeSql: (sql, values) => client.query(sql, values) },
    }));
  } finally {
    client.release(true);
  }
  let disconnected = false;
  for (let i = 0; i < 30; i++) {
    const { rows } = await service.runtime.pool.query('SELECT pid FROM pg_stat_activity WHERE pid = $1', [backendPid]);
    if (rows.length === 0) { disconnected = true; break; }
    await sleep(100);
  }
  assert.ok(disconnected);
  assert.equal(await repository.getJobById(lostJob.id), null);
  assert.equal((await service.runtime.boss.findJobs(SCRAPE_QUEUE, { data: { jobId: lostJob.id } })).length, 0);
  console.log('  PASS  abrupt transaction connection loss leaves neither record committed');

  // Check the real HTTP error contract without exposing database details.
  // Only this fixture URL fails; the shared worker and other jobs keep running.
  await service.runtime.pool.query(`
    CREATE FUNCTION reject_atomic_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.url = 'https://example.com/atomic-http-failure' THEN
        RAISE EXCEPTION 'injected private database detail';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER reject_atomic_fixture BEFORE INSERT ON jobs
      FOR EACH ROW EXECUTE FUNCTION reject_atomic_fixture();
  `);
  try {
    const response = await fetch(`${process.env.E2E_API_URL}/api/scrape`, {
      method: 'POST',
      headers: { authorization: 'Bearer e2e-test-key', 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/atomic-http-failure' }),
    });
    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.message, 'Failed to enqueue scrape job');
    assert.ok(!JSON.stringify(body).includes('private database detail'));
    console.log('  PASS  HTTP enqueue failure returns 502 without internal database details');
  } finally {
    await service.runtime.pool.query('DROP TRIGGER reject_atomic_fixture ON jobs; DROP FUNCTION reject_atomic_fixture()');
  }
} finally {
  await service.onModuleDestroy();
}
