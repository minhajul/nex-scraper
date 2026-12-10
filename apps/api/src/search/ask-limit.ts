import { HttpException, HttpStatus } from '@nestjs/common';
import type { Pool } from 'pg';
import { takeRateLimit } from '../rate-limit';

/** Questions one user may send to Claude in an hour. */
export const ASK_LIMIT_PER_HOUR = 30;

/**
 * Counts a question against its asker's hourly limit: one bucket per user in
 * auth_rate_limits, as sign-in limits are kept. A question over the limit isn't
 * counted and is refused with 429, so parallel questions can't overrun it.
 */
export async function countAsk(pool: Pool, ownerId: string): Promise<void> {
  const counted = await takeRateLimit(pool, `ask:${ownerId}`, { windowSeconds: 60 * 60, limit: ASK_LIMIT_PER_HOUR });
  if (counted === null) {
    throw new HttpException(
      "You've asked a lot of questions this hour. Try again later.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
