const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { ConflictException, UnauthorizedException } = require('@nestjs/common');
const { AuthService, TOTAL_FAILURE_LIMIT, EMAIL_FAILURE_LIMIT } = require('../dist/auth/auth.service');

/** An in-memory auth_rate_limits table for the statements AuthService runs; `clock.now` is in ms. */
function fakeRateLimits() {
  const rows = new Map();
  const clock = { now: 0 };
  const pool = {
    query: async (sql, [key] = []) => {
      const row = rows.get(key);
      if (sql.startsWith('SELECT attempts')) return { rows: row && row.resetsAt >= clock.now ? [row] : [] };
      if (sql.startsWith('INSERT INTO auth_rate_limits')) {
        if (!row || row.resetsAt < clock.now) rows.set(key, { attempts: 1, resetsAt: clock.now + 60_000 });
        else row.attempts += 1;
        return { rows: [{ attempts: rows.get(key).attempts }] };
      }
      if (sql.startsWith('UPDATE auth_rate_limits')) {
        if (row && row.attempts > 0) row.attempts -= 1;
        return { rows: [] };
      }
      if (sql.startsWith('DELETE FROM auth_rate_limits')) {
        for (const [k, r] of rows) if (r.resetsAt < clock.now) rows.delete(k);
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  return { clock, auth: new AuthService({ pool }) };
}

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
