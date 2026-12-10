const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { ConflictException, UnauthorizedException } = require('@nestjs/common');
const { AuthService, TOTAL_FAILURE_LIMIT, EMAIL_FAILURE_LIMIT } = require('../dist/auth/auth.service');
const { deleteExpiredRateLimits, takeRateLimit } = require('../dist/rate-limit');
const { fakeRateLimitTable } = require('./helpers.cjs');

/** AuthService over an in-memory auth_rate_limits table; `clock.now` is in ms. */
function fakeRateLimits() {
  const { pool, clock } = fakeRateLimitTable();
  return { clock, auth: new AuthService({ pool }) };
}

test('a bucket counts each use in its window and starts over once the window ends', async () => {
  const { pool, clock } = fakeRateLimitTable();
  const minute = { windowSeconds: 60 };
  assert.equal(await takeRateLimit(pool, 'k', minute), 1);
  assert.equal(await takeRateLimit(pool, 'k', minute), 2);
  assert.equal(await takeRateLimit(pool, 'other', minute), 1);
  clock.now += 60_001;
  assert.equal(await takeRateLimit(pool, 'k', minute), 1);
});

test('a capped bucket refuses uses past its limit without counting them', async () => {
  const { pool, clock, rows } = fakeRateLimitTable();
  const capped = { windowSeconds: 60, limit: 2 };
  const results = await Promise.all(Array.from({ length: 5 }, () => takeRateLimit(pool, 'k', capped)));
  assert.deepEqual(results, [1, 2, null, null, null]);
  assert.equal(rows.get('k').attempts, 2);
  clock.now += 60_001;
  assert.equal(await takeRateLimit(pool, 'k', capped), 1);
});

test('the statement resets an expired bucket and only applies the cap when one is given', async () => {
  const queries = [];
  const pool = {
    query: async (sql, params) => {
      queries.push({ sql: sql.replace(/\s+/g, ' '), params });
      return { rows: [] };
    },
  };
  assert.equal(await takeRateLimit(pool, 'k', { windowSeconds: 60 }), null);
  await takeRateLimit(pool, 'k', { windowSeconds: 3600, limit: 30 });
  assert.deepEqual(
    queries.map((q) => q.params),
    [
      ['k', 60, null],
      ['k', 3600, 30],
    ],
  );
  assert.match(queries[0].sql, /VALUES \(\$1, now\(\) \+ \$2 \* interval '1 second'\)/);
  assert.match(
    queries[0].sql,
    /WHERE auth_rate_limits\.resets_at < now\(\) OR \$3::int IS NULL OR auth_rate_limits\.attempts < \$3 RETURNING attempts/,
  );
});

test('expired buckets are deleted an hour after their window ends', async () => {
  const { pool, clock, rows } = fakeRateLimitTable();
  await takeRateLimit(pool, 'old', { windowSeconds: 60 });
  clock.now += 30 * 60_000;
  await takeRateLimit(pool, 'recent', { windowSeconds: 60 });
  clock.now += 32 * 60_000;
  await deleteExpiredRateLimits(pool);
  assert.deepEqual([...rows.keys()], ['recent']);
});

const ok = async () => 'session';
const wrongPassword = async () => {
  throw new UnauthorizedException('Email or password is incorrect');
};
const emailTaken = async () => {
  throw new ConflictException('An account with this email already exists. Sign in instead.');
};
const tooMany = (error) => error.getStatus() === 429 && /Too many sign-in attempts/.test(error.message);

test('successful sign-ins do not use up anyone’s budget', async () => {
  const { auth } = fakeRateLimits();
  for (let i = 0; i < 3 * TOTAL_FAILURE_LIMIT; i++) {
    assert.equal(await auth.limitFailures(`user${i % 7}@ex.com`, ok), 'session');
  }
  for (let i = 0; i < EMAIL_FAILURE_LIMIT; i++) {
    await assert.rejects(auth.limitFailures('user1@ex.com', wrongPassword), UnauthorizedException);
  }
  assert.equal(await auth.limitFailures('user2@ex.com', ok), 'session');
});

test('an email is locked for a minute after repeated refusals', async () => {
  const { auth, clock } = fakeRateLimits();
  for (let i = 0; i < EMAIL_FAILURE_LIMIT; i++) {
    const email = i % 2 ? 'alice@ex.com' : ' Alice@Ex.com';
    await assert.rejects(auth.limitFailures(email, wrongPassword), UnauthorizedException);
  }
  let ran = false;
  const correct = async () => {
    ran = true;
    return 'session';
  };
  await assert.rejects(auth.limitFailures('alice@ex.com', correct), tooMany);
  assert.equal(ran, false, 'a locked email is not even tried');
  assert.equal(await auth.limitFailures('bob@ex.com', ok), 'session');

  clock.now += 60_001;
  assert.equal(await auth.limitFailures('alice@ex.com', correct), 'session');
});

test('parallel guesses for one email cannot get past its limit', async () => {
  const { auth } = fakeRateLimits();
  let tried = 0;
  const slowWrong = async () => {
    tried++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    throw new UnauthorizedException('Email or password is incorrect');
  };
  const results = await Promise.allSettled(
    Array.from({ length: 5 * EMAIL_FAILURE_LIMIT }, () => auth.limitFailures('alice@ex.com', slowWrong)),
  );
  assert.equal(tried, EMAIL_FAILURE_LIMIT);
  assert.equal(results.filter((r) => r.status === 'rejected' && tooMany(r.reason)).length, 4 * EMAIL_FAILURE_LIMIT);
});

test('the total bucket stops a run of refusals across many emails, for everyone', async () => {
  const { auth, clock } = fakeRateLimits();
  for (let i = 0; i < TOTAL_FAILURE_LIMIT; i++) {
    await assert.rejects(
      auth.limitFailures(`guess${i}@ex.com`, i % 2 ? wrongPassword : emailTaken),
      (error) => error.getStatus() !== 429,
    );
  }
  await assert.rejects(auth.limitFailures('new@ex.com', ok), tooMany);
  await assert.rejects(auth.limitFailures('guess0@ex.com', ok), tooMany);

  clock.now += 60_001;
  assert.equal(await auth.limitFailures('new@ex.com', ok), 'session');
  assert.equal(TOTAL_FAILURE_LIMIT, 100);
  assert.equal(EMAIL_FAILURE_LIMIT, 10);
});

test('errors that are not refusals, such as a database outage, are not counted', async () => {
  const { auth } = fakeRateLimits();
  const broken = async () => {
    throw new Error('database down');
  };
  for (let i = 0; i < 3 * EMAIL_FAILURE_LIMIT; i++) {
    await assert.rejects(auth.limitFailures('alice@ex.com', broken), /database down/);
  }
  assert.equal(await auth.limitFailures('alice@ex.com', ok), 'session');
});
