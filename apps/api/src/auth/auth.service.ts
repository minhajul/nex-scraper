import { createHash, randomBytes } from 'node:crypto';
import { ConflictException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { User } from '@nex/shared';
import { JobsService } from '../scrape/jobs.service';
import { hashPassword, verifyPassword } from './password';

export const SESSION_SECONDS = 7 * 24 * 60 * 60;

/** A new sign-in: the token for the session cookie, its account and lifetime in seconds. */
export interface Session {
  token: string;
  user: User;
  expiresIn: number;
}
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const emailRateLimitKey = (email: string) => tokenHash(`email:${email.trim().toLowerCase()}`);
/** The key of the bucket every refusal counts towards; never a hash, so no email key can match it. */
const TOTAL_RATE_LIMIT_KEY = 'all';
const rateLimited = () => new HttpException('Too many sign-in attempts. Try again in a minute.', 429);

/** Refused sign-ins and registrations allowed per minute for one email address. */
export const EMAIL_FAILURE_LIMIT = 10;
/** Refused sign-ins and registrations allowed per minute in all, across every email (see limitFailures). */
export const TOTAL_FAILURE_LIMIT = 100;
const dummyHash = `00000000000000000000000000000000:${'00'.repeat(64)}`;

@Injectable()
export class AuthService {
  constructor(private readonly jobs: JobsService) {}

  /**
   * Runs a sign-in or registration under the rate limits. Only refused attempts count: a wrong
   * email or password, or registering an email that already has an account.
   *
   * Two buckets, each reset a minute after its first count:
   * - per email: EMAIL_FAILURE_LIMIT. Each attempt takes a slot before it runs, so parallel
   *   guesses can't overrun it; a success or an error that isn't a refusal gives it back.
   * - in all: TOTAL_FAILURE_LIMIT, a backstop against guessing across many emails. It is one
   *   bucket for everyone, not per client: browsers reach the API through the Next.js rewrite,
   *   so the client address is always the web pod's. Only refusals count, so other people's
   *   sign-ins never use it up.
   */
  async limitFailures<T>(email: string, attempt: () => Promise<T>): Promise<T> {
    const emailKey = emailRateLimitKey(email);
    const total = await this.jobs.pool.query(
      'SELECT attempts FROM auth_rate_limits WHERE key = $1 AND resets_at >= now()',
      [TOTAL_RATE_LIMIT_KEY],
    );
    if ((total.rows[0]?.attempts ?? 0) >= TOTAL_FAILURE_LIMIT) throw rateLimited();
    if ((await this.count(emailKey)) > EMAIL_FAILURE_LIMIT) throw rateLimited();

    try {
      const result = await attempt();
      await this.uncount(emailKey);
      return result;
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ConflictException) {
        await this.count(TOTAL_RATE_LIMIT_KEY);
        await this.jobs.pool.query('DELETE FROM auth_rate_limits WHERE resets_at < now()');
      } else {
        await this.uncount(emailKey);
      }
      throw error;
    }
  }

  /** Adds one to a bucket, starting a new minute if its last one is over; returns the count. */
  private async count(key: string): Promise<number> {
    const result = await this.jobs.pool.query(
      `INSERT INTO auth_rate_limits(key, resets_at) VALUES ($1, now() + interval '1 minute')
       ON CONFLICT(key) DO UPDATE SET
         attempts = CASE WHEN auth_rate_limits.resets_at < now() THEN 1 ELSE auth_rate_limits.attempts + 1 END,
         resets_at = CASE WHEN auth_rate_limits.resets_at < now() THEN now() + interval '1 minute' ELSE auth_rate_limits.resets_at END
       RETURNING attempts`,
      [key],
    );
    return result.rows[0].attempts;
  }

  private async uncount(key: string): Promise<void> {
    await this.jobs.pool.query('UPDATE auth_rate_limits SET attempts = attempts - 1 WHERE key = $1 AND attempts > 0', [
      key,
    ]);
  }

  async register(email: string, password: string) {
    const hash = await hashPassword(password);
    let user: User;
    try {
      const result = await this.jobs.pool.query(
        'INSERT INTO users(email, password_hash) VALUES ($1, $2) RETURNING id, email',
        [email.trim().toLowerCase(), hash],
      );
      user = result.rows[0];
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new ConflictException('An account with this email already exists. Sign in instead.');
      throw error;
    }
    return this.createSession(user);
  }

  async login(email: string, password: string) {
    const result = await this.jobs.pool.query('SELECT id, email, password_hash FROM users WHERE email = $1', [
      email.trim().toLowerCase(),
    ]);
    const user = result.rows[0];
    const matches = await verifyPassword(password, user?.password_hash ?? dummyHash);
    if (!user || !matches) throw new UnauthorizedException('Email or password is incorrect');
    return this.createSession(user);
  }

  private async createSession(user: User): Promise<Session> {
    const token = randomBytes(32).toString('hex');
    await this.jobs.pool.query('DELETE FROM sessions WHERE expires_at <= now()');
    await this.jobs.pool.query(
      `INSERT INTO sessions(token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 second')`,
      [tokenHash(token), user.id, SESSION_SECONDS],
    );
    return {
      token,
      user: { id: user.id, email: user.email },
      expiresIn: SESSION_SECONDS,
    };
  }

  async userForToken(token: string): Promise<User | null> {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const result = await this.jobs.pool.query(
      `SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = $1 AND expires_at > now()`,
      [tokenHash(token)],
    );
    return result.rows[0] ?? null;
  }

  async logout(token: string): Promise<void> {
    await this.jobs.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
  }
}
