import type { Pool, PoolClient } from 'pg';

export interface RateLimitWindow {
  /** Length of a bucket's window; it starts at the bucket's first use. */
  windowSeconds: number;
  /** When set, a use that would go past it isn't counted, so parallel callers can't overrun it. */
  limit?: number;
}

/**
 * Counts one use of the bucket `key` in the auth_rate_limits table, starting a
 * new window if its last one is over. Returns the bucket's count including this
 * use, or null when `limit` was already reached (that use is not counted).
 */
export async function takeRateLimit(
  db: Pool | PoolClient,
  key: string,
  { windowSeconds, limit }: RateLimitWindow,
): Promise<number | null> {
  const result = await db.query<{ attempts: number }>(
    `INSERT INTO auth_rate_limits(key, resets_at) VALUES ($1, now() + $2 * interval '1 second')
     ON CONFLICT(key) DO UPDATE SET
       attempts = CASE WHEN auth_rate_limits.resets_at < now() THEN 1 ELSE auth_rate_limits.attempts + 1 END,
       resets_at = CASE WHEN auth_rate_limits.resets_at < now() THEN EXCLUDED.resets_at ELSE auth_rate_limits.resets_at END
     WHERE auth_rate_limits.resets_at < now() OR $3::int IS NULL OR auth_rate_limits.attempts < $3
     RETURNING attempts`,
    [key, windowSeconds, limit ?? null],
  );
  return result.rows[0]?.attempts ?? null;
}

/** Gives back one use of the bucket `key` (see takeRateLimit). */
export async function releaseRateLimit(db: Pool | PoolClient, key: string): Promise<void> {
  await db.query('UPDATE auth_rate_limits SET attempts = attempts - 1 WHERE key = $1 AND attempts > 0', [key]);
}

/**
 * Deletes buckets whose window ended over an hour ago; an expired bucket
 * already counts as empty, so this only keeps the table small. The worker
 * runs it with its reaper.
 */
export async function deleteExpiredRateLimits(db: Pool | PoolClient): Promise<void> {
  await db.query(`DELETE FROM auth_rate_limits WHERE resets_at < now() - interval '1 hour'`);
}
