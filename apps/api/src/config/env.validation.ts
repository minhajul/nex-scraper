/**
 * Fail-fast environment validation. Runs at bootstrap: the app refuses to
 * start when a required variable is missing or malformed, instead of
 * failing later on the first request.
 */
export interface ValidatedEnv {
  NODE_ENV: string;
  PORT: number;
  FIRECRAWL_API_URL: string;
  FIRECRAWL_API_KEY: string;
  S3_ENDPOINT: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
  S3_BUCKET_NAME: string;
}

function requireString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value.trim();
}

function requireUrl(config: Record<string, unknown>, key: string): string {
  const value = requireString(config, key);
  try {
    // eslint-disable-next-line no-new
    new URL(value);
  } catch {
    throw new Error(`Environment variable ${key} must be a valid URL, got "${value}"`);
  }
  return value.replace(/\/+$/, ''); // tolerate trailing slashes
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const env: ValidatedEnv = {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    PORT: Number(config.PORT ?? 3000),
    FIRECRAWL_API_URL: requireUrl(config, 'FIRECRAWL_API_URL'),
    FIRECRAWL_API_KEY: requireString(config, 'FIRECRAWL_API_KEY'),
    S3_ENDPOINT: requireUrl(config, 'S3_ENDPOINT'),
    S3_ACCESS_KEY_ID: requireString(config, 'S3_ACCESS_KEY_ID'),
    S3_SECRET_ACCESS_KEY: requireString(config, 'S3_SECRET_ACCESS_KEY'),
    S3_BUCKET_NAME: requireString(config, 'S3_BUCKET_NAME'),
  };
  // Pass through everything else (e.g. DATABASE_URL for upcoming metadata work).
  return { ...config, ...env };
}
