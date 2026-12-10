const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { JobsRepository, JOBS_TABLE_DDL } = require('../dist/jobs/repository');
const { MAX_ACTIVE_JOBS_PER_USER } = require('../dist/jobs/policy');
const { JobsService } = require('../dist/scrape/jobs.service');
const { ScrapeController } = require('../dist/scrape/scrape.controller');

/** A pool whose queries are recorded with whitespace collapsed and answered by `respond`. */
function recordingPool(respond = () => ({ rows: [] })) {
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

/** A JobsService whose repository reports `active` unfinished jobs for the owner. */
function service(active) {
  const jobs = new JobsService({ get: () => undefined });
  const asked = [];
  jobs.runtime = {
    repository: {
      countActiveJobs: async (ownerId) => {
        asked.push(ownerId);
        if (active instanceof Error) throw active;
        return active;
      },
    },
  };
  return { jobs, asked };
}

const status = (code, message) => (error) =>
  error.getStatus() === code && (message === undefined || error.message === message);

test('claiming prefers the oldest queued job of an owner with nothing running, then the oldest overall', async () => {
  const { queries, pool } = recordingPool();
  assert.equal(await new JobsRepository(pool).claimNextJob(), null);
  const [{ sql }] = queries;
  const fair =
    "(SELECT q.id FROM jobs q WHERE q.status = 'queued' AND NOT EXISTS (SELECT 1 FROM jobs r WHERE r.owner_id = q.owner_id AND r.status = 'running') ORDER BY q.created_at, q.id LIMIT 1 FOR UPDATE SKIP LOCKED)";
  const oldest = "(SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)";
  assert.ok(sql.includes(`WHERE id = COALESCE( ${fair}, ${oldest})`), sql);
  // Each run is counted, so the reaper knows when a job has had its attempts.
  assert.match(sql, /SET status = 'running', attempts = attempts \+ 1, error = NULL, finished_at = NULL/);
});

test('the claim walks the queued index; the per-user count has its own partial index', () => {
  assert.match(JOBS_TABLE_DDL, /idx_jobs_queued ON jobs \(created_at, id\) WHERE status = 'queued'/);
  assert.match(
    JOBS_TABLE_DDL,
    /idx_jobs_owner_active ON jobs \(owner_id, status\) WHERE status IN \('queued', 'running'\)/,
  );
});

test("an owner's active jobs are the queued and running ones", async () => {
  const { queries, pool } = recordingPool(() => ({ rows: [{ active: 7 }] }));
  assert.equal(await new JobsRepository(pool).countActiveJobs('alice'), 7);
  assert.deepEqual(queries, [
    {
      sql: "SELECT count(*)::int AS active FROM jobs WHERE owner_id = $1 AND status IN ('queued', 'running')",
      params: ['alice'],
    },
  ]);
});

test('a user may have 20 jobs queued or running at once', async () => {
  assert.equal(MAX_ACTIVE_JOBS_PER_USER, 20);
  const { jobs, asked } = service(19);
  await jobs.assertCanQueue('alice');
  assert.deepEqual(asked, ['alice']);
  await assert.rejects(
    service(20).jobs.assertCanQueue('alice'),
    status(429, 'You have 20 scrapes waiting. Let some finish first.'),
  );
});

test('queueing several jobs at once must fit within the limit', async () => {
  await service(15).jobs.assertCanQueue('alice', 5);
  await assert.rejects(
    service(15).jobs.assertCanQueue('alice', 6),
    status(429, 'You have 15 scrapes waiting, and at most 20 can wait at once. Let some finish first.'),
  );
});

test('a database error while counting is reported like a failed enqueue', async () => {
  await assert.rejects(service(new Error('connection refused')).jobs.assertCanQueue('alice'), status(502));
});

test('new scrapes and retries are refused at the limit, before anything is queued', async () => {
  const { jobs } = service(20);
  let enqueued = 0;
  jobs.enqueueScrape = async () => {
    enqueued++;
  };
  jobs.getJob = async (id) => ({ id, status: 'failed', kind: 'scrape', url: 'https://8.8.8.8/' });
  const controller = new ScrapeController(jobs, {});
  const request = { user: { id: 'alice' } };
  await assert.rejects(controller.scrape({ url: 'https://8.8.8.8/' }, request), status(429));
  await assert.rejects(controller.retry('old', request), status(429));
  assert.equal(enqueued, 0);
});
