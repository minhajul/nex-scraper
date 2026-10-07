import { Pool } from 'pg';
import { STALE_JOB_SECONDS } from './policy';

/**
 * The domain row for a scrape job — the durable, queryable record of one
 * scrape. pg-boss only handles queue delivery; this table is the source of
 * truth for status and (later) metadata / vector embeddings. Shared by the
 * API (create + read) and the worker (read + update).
 */
export type ScrapeJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface ScrapeJobRow {
  id: string;
  url: string;
  status: ScrapeJobStatus;
  r2Bucket: string | null;
  r2Key: string | null;
  title: string | null;
  sizeBytes: number | null;
  error: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
}

/**
 * Idempotent schema bootstrap — both entrypoints run this on startup, so
 * no separate migration step is needed. Replace with real migrations
 * (node-pg-migrate / Prisma) once the schema grows beyond this.
 */
export const JOBS_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued'
      CONSTRAINT jobs_status_check CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    r2_bucket TEXT,
    r2_key TEXT,
    title TEXT,
    size_bytes INTEGER,
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status);
  CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs (created_at DESC);
`;

// Advisory-lock key so the API and worker pods (which bootstrap concurrently
// on a fresh deploy) cannot race on CREATE INDEX IF NOT EXISTS.
const SCHEMA_LOCK_KEY = 'nex-scraper:schema';

export async function ensureSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`SELECT pg_advisory_lock(hashtext('${SCHEMA_LOCK_KEY}')::bigint)`);
    try {
      await client.query(JOBS_TABLE_DDL);
      // pgvector is required for the embeddings roadmap but optional today;
      // the image ships it, so this normally just enables it in one shot.
      await client.query(`
        DO $$
        BEGIN
          CREATE EXTENSION IF NOT EXISTS vector;
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'pgvector extension not available — embedding work will fail until it is enabled';
        END $$;
      `);
    } finally {
      await client.query(`SELECT pg_advisory_unlock(hashtext('${SCHEMA_LOCK_KEY}')::bigint)`);
    }
  } finally {
    client.release();
  }
}

const COLUMNS =
  'id, url, status, r2_bucket, r2_key, title, size_bytes, error, attempts, created_at, updated_at, finished_at';

function mapRow(row: Record<string, unknown>): ScrapeJobRow {
  return {
    id: row.id as string,
    url: row.url as string,
    status: row.status as ScrapeJobStatus,
    r2Bucket: (row.r2_bucket as string | null) ?? null,
    r2Key: (row.r2_key as string | null) ?? null,
    title: (row.title as string | null) ?? null,
    sizeBytes: (row.size_bytes as number | null) ?? null,
    error: (row.error as string | null) ?? null,
    attempts: row.attempts as number,
    createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date,
    finishedAt: (row.finished_at as Date | null) ?? null,
  };
}

export interface CompletionResult {
  bucket: string;
  key: string;
  title?: string;
  sizeBytes: number;
}

/** All job-row access lives here — the API uses create/get, the worker the transitions. */
export class JobsRepository {
  constructor(private readonly pool: Pool) {}

  async createJob(url: string): Promise<ScrapeJobRow> {
    const result = await this.pool.query(
      `INSERT INTO jobs (url) VALUES ($1) RETURNING ${COLUMNS}`,
      [url],
    );
    return mapRow(result.rows[0]);
  }

  async getJobById(id: string): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(`SELECT ${COLUMNS} FROM jobs WHERE id = $1`, [id]);
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async claimJob(id: string): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'running', attempts = attempts + 1, error = NULL,
           finished_at = NULL, updated_at = now()
       WHERE id = $1 AND status = 'queued'
       RETURNING ${COLUMNS}`,
      [id],
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async markCompleted(id: string, result: CompletionResult): Promise<boolean> {
    const updated = await this.pool.query(
      `UPDATE jobs
       SET status = 'completed',
           r2_bucket = $2,
           r2_key = $3,
           title = $4,
           size_bytes = $5,
           error = NULL,
           finished_at = now(),
           updated_at = now()
       WHERE id = $1 AND status = 'running'`,
      [id, result.bucket, result.key, result.title ?? null, result.sizeBytes],
    );
    return updated.rowCount === 1;
  }

  async markFailed(
    id: string,
    error: string,
    expectedStatus: 'queued' | 'running' = 'running',
  ): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
       WHERE id = $1 AND status = $3`,
      [id, error, expectedStatus],
    );
    return result.rowCount === 1;
  }

  /**
   * A worker crash/eviction mid-scrape leaves its row in 'running' forever
   * (pg-boss expires the queue job with retries disabled and never touches
   * the domain row). The worker reaps those on a timer. The threshold sits
   * above the complete processing budget and queue expiry so live work
   * has time to finish. Conditional transitions preserve terminal results.
   */
  async reapStaleRunning(): Promise<string[]> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'failed',
           error = 'reaped: interrupted (worker restart or crash)',
           finished_at = now(),
           updated_at = now()
       WHERE status = 'running' AND updated_at < now() - ($1 * interval '1 second')
       RETURNING id`,
      [STALE_JOB_SECONDS],
    );
    return result.rows.map((row) => row.id as string);
  }
}
