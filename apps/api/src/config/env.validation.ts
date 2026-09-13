/**
 * Fail-fast environment validation. Runs at bootstrap: the app refuses to
 * start when a required variable is missing or malformed, instead of
 * failing later on the first request.
 *
 * The API only enqueues scrape jobs and serves their status — it never
 * talks to Firecrawl or object storage directly (the worker does).
 */
export interface ValidatedEnv {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
}

function requireString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value.trim();
}

function requirePostgresUrl(config: Record<string, unknown>, key: string): string {
  const value = requireString(config, key);
  if (!/^postgres(ql)?:\/\//i.test(value)) {
    throw new Error(`Environment variable ${key} must be a postgresql:// connection string`);
  }
  try {
    // eslint-disable-next-line no-new
    new URL(value);
  } catch {
    throw new Error(`Environment variable ${key} is not a valid URL: "${value}"`);
  }
  return value;
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const env: ValidatedEnv = {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    PORT: Number(config.PORT ?? 3000),
    DATABASE_URL: requirePostgresUrl(config, 'DATABASE_URL'),
  };
  return { ...config, ...env };
}
