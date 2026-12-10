import { Pool } from 'pg';
import { DATABASE_TIMEOUT_MS } from './policy';
import { ensureSchema, JobsRepository } from './repository';

export async function openJobsRuntime(
  connectionString: string,
  onError: (message: string) => void,
  maxConnections = 10,
) {
  const pool = new Pool({
    connectionString,
    max: maxConnections,
    connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
    statement_timeout: DATABASE_TIMEOUT_MS,
  });
  pool.on('error', (error: Error) => onError(`postgres: ${error.message}`));

  let closing: Promise<void> | undefined;
  const close = () => (closing ??= pool.end());

  try {
    await ensureSchema(pool);
    return { pool, repository: new JobsRepository(pool), close };
  } catch (error) {
    await close().catch((cleanupError: Error) => onError(`Startup cleanup failed: ${cleanupError.message}`));
    throw error;
  }
}

export type JobsRuntime = Awaited<ReturnType<typeof openJobsRuntime>>;
