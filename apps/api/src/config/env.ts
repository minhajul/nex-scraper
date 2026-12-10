function requireString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  const cleaned = value
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  if (cleaned.length === 0) {
    throw new Error(`Environment variable ${key} cannot be empty`);
  }
  return cleaned;
}

function optionalString(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  return cleaned || undefined;
}

/** "true" or "false" (any case), or `fallback` when unset or empty; anything else is a typo and stops the boot. */
function optionalBoolean(config: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = optionalString(config, key)?.toLowerCase();
  if (value === undefined) return fallback;
  if (value !== 'true' && value !== 'false') {
    throw new Error(`Environment variable ${key} must be "true" or "false", got "${String(config[key])}"`);
  }
  return value === 'true';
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
  /** Mark the session cookie Secure; set it when the app is served over HTTPS. */
  COOKIE_SECURE: boolean;
  /** Whether new accounts can register; "false" closes POST /api/auth/register. */
  ALLOW_REGISTRATION: boolean;
}

export function validateApiEnv(config: Record<string, unknown>): Record<string, unknown> {
  const port = Number(config.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Environment variable PORT must be an integer between 1 and 65535, got "${String(config.PORT)}"`);
  }
  const env: ApiEnv = {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    PORT: port,
    DATABASE_URL: requirePostgresUrl(config, 'DATABASE_URL'),
    COOKIE_SECURE: optionalString(config, 'COOKIE_SECURE') === 'true',
    ALLOW_REGISTRATION: optionalBoolean(config, 'ALLOW_REGISTRATION', true),
  };
  return { ...config, ...env };
}

export interface WorkerEnv {
  NODE_ENV: string;
  DATABASE_URL: string;
  FIRECRAWL_API_URL: string;
  /** Optional: only needed when Firecrawl Local runs with --token. */
  FIRECRAWL_API_KEY?: string;
  /** Optional: the Firecrawl Local that converts uploaded files (allowed to reach RustFS). */
  FIRECRAWL_CONVERT_URL?: string;
}

export function loadWorkerEnv(config: Record<string, unknown>): WorkerEnv {
  return {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    DATABASE_URL: requirePostgresUrl(config, 'DATABASE_URL'),
    FIRECRAWL_API_URL: requireUrl(config, 'FIRECRAWL_API_URL'),
    FIRECRAWL_API_KEY: optionalString(config, 'FIRECRAWL_API_KEY'),
    FIRECRAWL_CONVERT_URL: optionalString(config, 'FIRECRAWL_CONVERT_URL')
      ? requireUrl(config, 'FIRECRAWL_CONVERT_URL')
      : undefined,
  };
}
