// Simulate a queue created by the previous version; startup must update it.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PgBoss } = require('pg-boss');
const { SCRAPE_QUEUE } = require('./dist/jobs/policy');
const boss = new PgBoss({ connectionString: process.env.E2E_DATABASE_URL });
try {
  await boss.start();
  await boss.createQueue(SCRAPE_QUEUE, { retryLimit: 2, expireInSeconds: 900 });
} finally {
  await boss.stop();
}
