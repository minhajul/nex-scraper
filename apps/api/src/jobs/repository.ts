import { Pool, PoolClient } from 'pg';
import { STALE_JOB_SECONDS } from './policy';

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

const SCHEMA_LOCK_KEY = 'nex-scraper:schema';

export async function ensureSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`SELECT pg_advisory_lock(hashtext('${SCHEMA_LOCK_KEY}')::bigint)`);
    try {
      await client.query(JOBS_TABLE_DDL);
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

export class JobsRepository {
  constructor(private readonly pool: Pool) {}

  async createJob(url: string, client: Pool | PoolClient = this.pool): Promise<ScrapeJobRow> {
    const result = await client.query(
      `INSERT INTO jobs (url) VALUES ($1) RETURNING ${COLUMNS}`,
      [url],
    );
    return mapRow(result.rows[0]);
  }

  async getJobById(id: string): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(`SELECT ${COLUMNS} FROM jobs WHERE id = $1`, [id]);
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async listRecentJobs(): Promise<ScrapeJobRow[]> {
    const result = await this.pool.query(`SELECT ${COLUMNS} FROM jobs ORDER BY created_at DESC, id DESC LIMIT 25`);
    return result.rows.map(mapRow);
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

  async markFailed(id: string, error: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'running'`,
      [id, error],
    );
    return result.rowCount === 1;
  }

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
