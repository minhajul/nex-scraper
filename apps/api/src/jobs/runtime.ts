import { Pool } from 'pg';
import { PgBoss } from 'pg-boss';
import { ensureSchema, JobsRepository } from './repository';
import { DATABASE_TIMEOUT_MS, ensureScrapeQueue, WORKER_SHUTDOWN_TIMEOUT_MS } from './policy';

/** Shared setup and cleanup; each entrypoint owns the returned resources. */
export async function openJobsRuntime(
  connectionString: string,
  onError: (message: string) => void,
  maxConnections = 10,
) {
  const pool = new Pool({
    connectionString, max: maxConnections,
    connectionTimeoutMillis: DATABASE_TIMEOUT_MS, statement_timeout: DATABASE_TIMEOUT_MS,
  });
  const boss = new PgBoss({ connectionString, connectionTimeoutMillis: DATABASE_TIMEOUT_MS });
  pool.on('error', (error: Error) => onError(`postgres: ${error.message}`));
  boss.on('error', (error: Error) => onError(`pg-boss: ${error.message}`));

  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    try {
      await boss.stop({ graceful: true, timeout: WORKER_SHUTDOWN_TIMEOUT_MS });
    } finally {
      await pool.end();
    }
  })();

  try {
    await ensureSchema(pool);
    await boss.start();
    await ensureScrapeQueue(boss);
    return { pool, boss, repository: new JobsRepository(pool), close };
  } catch (error) {
    await close().catch((cleanupError: Error) => onError(`Startup cleanup failed: ${cleanupError.message}`));
    throw error;
  }
}

export type JobsRuntime = Awaited<ReturnType<typeof openJobsRuntime>>;
