import { Pool } from 'pg';
import { ScrapeJobRow } from './types';

const COLUMNS =
  'id, url, status, r2_bucket, r2_key, title, size_bytes, error, attempts, created_at, updated_at, finished_at';

function mapRow(row: Record<string, unknown>): ScrapeJobRow {
  return {
    id: row.id as string,
    url: row.url as string,
    status: row.status as ScrapeJobRow['status'],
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

  async getJobById(id: string): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(`SELECT ${COLUMNS} FROM jobs WHERE id = $1`, [id]);
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async markRunning(id: string): Promise<void> {
    await this.pool.query(
      `UPDATE jobs
       SET status = 'running', attempts = attempts + 1, error = NULL, updated_at = now()
       WHERE id = $1`,
      [id],
    );
  }

  async markCompleted(id: string, result: CompletionResult): Promise<void> {
    await this.pool.query(
      `UPDATE jobs
       SET status = 'completed',
           r2_bucket = $2,
           r2_key = $3,
           title = $4,
           size_bytes = $5,
           finished_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [id, result.bucket, result.key, result.title ?? null, result.sizeBytes],
    );
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.pool.query(
      `UPDATE jobs
       SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, error],
    );
  }
}
