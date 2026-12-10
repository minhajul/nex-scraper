import { HttpException, HttpStatus } from '@nestjs/common';

/** Questions one user may send to Claude in an hour. */
export const ASK_LIMIT_PER_HOUR = 30;

interface Pool {
  query(sql: string, params: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/**
 * Counts a question against its asker's hourly limit, in the auth_rate_limits
 * table (as sign-in limits are): one bucket per user, reset an hour after its
 * first question. A question over the limit isn't counted and is refused with 429.
 */
export async function countAsk(pool: Pool, ownerId: string): Promise<void> {
  // The update only happens while there is room, so parallel questions can't overrun the limit.
  const result = await pool.query(
    `INSERT INTO auth_rate_limits(key, resets_at) VALUES ($1, now() + interval '1 hour')
     ON CONFLICT(key) DO UPDATE SET
       attempts = CASE WHEN auth_rate_limits.resets_at < now() THEN 1 ELSE auth_rate_limits.attempts + 1 END,
       resets_at = CASE WHEN auth_rate_limits.resets_at < now() THEN now() + interval '1 hour' ELSE auth_rate_limits.resets_at END
     WHERE auth_rate_limits.resets_at < now() OR auth_rate_limits.attempts < $2
     RETURNING attempts`,
    [`ask:${ownerId}`, ASK_LIMIT_PER_HOUR],
  );
  if (!result.rows.length) {
    throw new HttpException(
      "You've asked a lot of questions this hour. Try again later.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
