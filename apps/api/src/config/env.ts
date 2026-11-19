function requireString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  const cleaned = value.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (cleaned.length === 0) {
    throw new Error(`Environment variable ${key} cannot be empty`);
  }
  return cleaned;
}

function optionalString(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  return cleaned || undefined;
}

function requireUrl(config: Record<string, unknown>, key: string): string {
  const value = requireString(config, key);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Environment variable ${key} must be a valid URL, got "${value}"`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Environment variable ${key} must use http:// or https://, got "${value}"`);
  }
  return value.replace(/\/+$/, '');
}

function requirePostgresUrl(config: Record<string, unknown>, key: string): string {
  const value = requireString(config, key);
  if (!/^postgres(ql)?:\/\//i.test(value)) {
    throw new Error(`Environment variable ${key} must be a postgresql:// connection string`);
  }
  try {

    new URL(value);
  } catch {
    throw new Error(`Environment variable ${key} is not a valid URL: "${value}"`);
  }
  return value;
}

export interface ApiEnv {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  API_KEY: string;
}

export function validateApiEnv(config: Record<string, unknown>): Record<string, unknown> {
  const port = Number(config.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      `Environment variable PORT must be an integer between 1 and 65535, got "${String(config.PORT)}"`,
    );
  }
  const env: ApiEnv = {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    PORT: port,
    DATABASE_URL: requirePostgresUrl(config, 'DATABASE_URL'),
    API_KEY: requireString(config, 'API_KEY'),
  };
  return { ...config, ...env };
}

export interface WorkerEnv {
  NODE_ENV: string;
  DATABASE_URL: string;
  FIRECRAWL_API_URL: string;
  /** Optional: only needed when Firecrawl Local runs with --token. */
  FIRECRAWL_API_KEY?: string;
  S3_ENDPOINT: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
  S3_BUCKET_NAME: string;
}

export function loadWorkerEnv(config: Record<string, unknown>): WorkerEnv {
  return {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    DATABASE_URL: requirePostgresUrl(config, 'DATABASE_URL'),
    FIRECRAWL_API_URL: requireUrl(config, 'FIRECRAWL_API_URL'),
    FIRECRAWL_API_KEY: optionalString(config, 'FIRECRAWL_API_KEY'),
    S3_ENDPOINT: requireUrl(config, 'S3_ENDPOINT'),
    S3_ACCESS_KEY_ID: requireString(config, 'S3_ACCESS_KEY_ID'),
    S3_SECRET_ACCESS_KEY: requireString(config, 'S3_SECRET_ACCESS_KEY'),
    S3_BUCKET_NAME: requireString(config, 'S3_BUCKET_NAME'),
  };
}
