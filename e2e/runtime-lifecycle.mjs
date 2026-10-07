import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { Pool } = require('pg');
const { openJobsRuntime } = require('./dist/jobs/runtime');
const connectionString = process.env.E2E_DATABASE_URL;
const admin = new Pool({ connectionString });
try {
  assert.equal((await admin.query("SELECT extname FROM pg_extension WHERE extname = 'vector'")).rowCount, 0);
  console.log('  PASS  standard PostgreSQL runs the scrape flow without vector setup');

  const runtime = await openJobsRuntime(connectionString, message => console.error(message));
  const closing = runtime.close();
  assert.equal(runtime.close(), closing, 'repeated close shares the same cleanup');
  await closing;
  assert.equal(runtime.pool.ended, true);
  console.log('  PASS  repeated shutdown closes the runtime once');

  // This role can connect but cannot initialize the schema/queue. Failed
  // startup must release every connection, including partially opened ones.
  await admin.query("CREATE ROLE nex_startup_fixture LOGIN PASSWORD 'test'");
  try {
    const restricted = new URL(connectionString);
    restricted.username = 'nex_startup_fixture';
    restricted.password = 'test';
    await assert.rejects(openJobsRuntime(restricted.toString(), () => {}), /permission denied/);
    let remaining;
    for (let i = 0; i < 30; i++) {
      remaining = (await admin.query("SELECT pid FROM pg_stat_activity WHERE usename = 'nex_startup_fixture'")).rowCount;
      if (remaining === 0) break;
      await sleep(100);
    }
    assert.equal(remaining, 0, 'failed startup must not leave database connections');
    console.log('  PASS  startup failure releases database and queue resources');
  } finally {
    await admin.query('DROP ROLE nex_startup_fixture');
  }
} finally {
  await admin.end();
}
