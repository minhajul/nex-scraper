/** Fakes shared by several test files. */
const assert = require('node:assert/strict');
const { buffer } = require('node:stream/consumers');

/** A pool whose queries are recorded with whitespace collapsed and answered by `respond`. */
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

/** Reads a stream or async iterable of chunks into one Buffer. */
const readAll = (body) => buffer(body);

/**
 * An Anthropic client whose streamed messages end with `handler(params)`.
 * Each call's params and request options are kept in `calls`.
 */
function fakeAnthropic(handler) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        stream: (params, options) => {
          assert.ok(options.signal instanceof AbortSignal);
          calls.push({ params, options });
          return { finalMessage: async () => handler(params) };
        },
      },
    },
  };
}

/**
 * An in-memory auth_rate_limits table answering the statements of src/rate-limit.ts
 * (and AuthService's look at the total bucket). `clock.now` is the time in ms.
 */
function fakeRateLimitTable() {
  const rows = new Map();
  const clock = { now: 0 };
  const pool = {
    query: async (sql, params = []) => {
      const [key] = params;
      const row = rows.get(key);
      const live = row && row.resetsAt >= clock.now;
      if (sql.startsWith('SELECT attempts FROM auth_rate_limits')) return { rows: live ? [row] : [] };
      if (sql.startsWith('INSERT INTO auth_rate_limits')) {
        const [, windowSeconds, limit] = params;
        if (!live) rows.set(key, { attempts: 1, resetsAt: clock.now + windowSeconds * 1000 });
        else if (limit === null || row.attempts < limit) row.attempts += 1;
        else return { rows: [] };
        return { rows: [{ attempts: rows.get(key).attempts }] };
      }
      if (sql.startsWith('UPDATE auth_rate_limits')) {
        if (row && row.attempts > 0) row.attempts -= 1;
        return { rows: [] };
      }
      if (sql.startsWith('DELETE FROM auth_rate_limits')) {
        for (const [k, r] of rows) if (r.resetsAt < clock.now - 3_600_000) rows.delete(k);
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  return { pool, clock, rows };
}

module.exports = { fakeAnthropic, fakeRateLimitTable, readAll, recordingPool };
