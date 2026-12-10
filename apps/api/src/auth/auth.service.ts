import {
  ConflictException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { JobsService } from "../scrape/jobs.service";
import { hashPassword, verifyPassword } from "./password";

export const SESSION_SECONDS = 7 * 24 * 60 * 60;

export interface User {
  id: string;
  email: string;
}

/** A new sign-in: the token for the session cookie, its account and lifetime in seconds. */
export interface Session {
  token: string;
  user: User;
  expiresIn: number;
}
const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const dummyHash = "00000000000000000000000000000000:" + "00".repeat(64);

@Injectable()
export class AuthService {
  constructor(private readonly jobs: JobsService) {}

  async rateLimit(ip: string): Promise<void> {
    const result = await this.jobs.pool.query(
      `INSERT INTO auth_rate_limits(key, resets_at) VALUES ($1, now() + interval '1 minute')
       ON CONFLICT(key) DO UPDATE SET
         attempts = CASE WHEN auth_rate_limits.resets_at < now() THEN 1 ELSE auth_rate_limits.attempts + 1 END,
         resets_at = CASE WHEN auth_rate_limits.resets_at < now() THEN now() + interval '1 minute' ELSE auth_rate_limits.resets_at END
       RETURNING attempts`,
      [tokenHash(ip)],
    );
    if (result.rows[0].attempts > 20)
      throw new HttpException(
        "Too many sign-in attempts. Try again in a minute.",
        429,
      );
    await this.jobs.pool.query(
      "DELETE FROM auth_rate_limits WHERE resets_at < now()",
    );
  }

  async register(email: string, password: string) {
    const hash = await hashPassword(password);
    let user;
    try {
      const result = await this.jobs.pool.query(
        "INSERT INTO users(email, password_hash) VALUES ($1, $2) RETURNING id, email",
        [email.trim().toLowerCase(), hash],
      );
      user = result.rows[0];
    } catch (error) {
      if ((error as { code?: string }).code === "23505")
        throw new ConflictException(
          "An account with this email already exists. Sign in instead.",
        );
      throw error;
    }
    return this.createSession(user);
  }

  async login(email: string, password: string) {
    const result = await this.jobs.pool.query(
      "SELECT id, email, password_hash FROM users WHERE email = $1",
      [email.trim().toLowerCase()],
    );
    const user = result.rows[0];
    const matches = await verifyPassword(
      password,
      user?.password_hash ?? dummyHash,
    );
    if (!user || !matches)
      throw new UnauthorizedException("Email or password is incorrect");
    return this.createSession(user);
  }

  private async createSession(user: User): Promise<Session> {
    const token = randomBytes(32).toString("hex");
    await this.jobs.pool.query(
      "DELETE FROM sessions WHERE expires_at <= now()",
    );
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
    await this.jobs.pool.query("DELETE FROM sessions WHERE token_hash = $1", [
      tokenHash(token),
    ]);
  }
}
