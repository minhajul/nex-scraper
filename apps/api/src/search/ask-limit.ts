import { HttpException, HttpStatus } from '@nestjs/common';
import type { Pool } from 'pg';
import { takeRateLimit } from '../rate-limit';

export const ASK_LIMIT_PER_HOUR = 30;

/** A refused question isn't counted, so parallel questions can't overrun the limit. */
export async function countAsk(pool: Pool, ownerId: string): Promise<void> {
  const counted = await takeRateLimit(pool, `ask:${ownerId}`, { windowSeconds: 60 * 60, limit: ASK_LIMIT_PER_HOUR });
  if (counted === null) {
    throw new HttpException(
      "You've asked a lot of questions this hour. Try again later.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
