/**
 * Fail-fast environment validation for the worker: it needs the queue
 * database, Firecrawl and object storage credentials before it can do
 * anything useful, so refuse to start when something is missing.
 */
export interface ValidatedEnv {
  NODE_ENV: string;
  DATABASE_URL: string;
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

export function validateEnv(config: Record<string, unknown>): ValidatedEnv {
  return {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    DATABASE_URL: requirePostgresUrl(config, 'DATABASE_URL'),
    FIRECRAWL_API_URL: requireUrl(config, 'FIRECRAWL_API_URL'),
    FIRECRAWL_API_KEY: requireString(config, 'FIRECRAWL_API_KEY'),
    S3_ENDPOINT: requireUrl(config, 'S3_ENDPOINT'),
    S3_ACCESS_KEY_ID: requireString(config, 'S3_ACCESS_KEY_ID'),
    S3_SECRET_ACCESS_KEY: requireString(config, 'S3_SECRET_ACCESS_KEY'),
    S3_BUCKET_NAME: requireString(config, 'S3_BUCKET_NAME'),
  };
}
