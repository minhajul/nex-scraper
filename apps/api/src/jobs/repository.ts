import { Pool, PoolClient } from "pg";
import { STALE_JOB_SECONDS } from "./policy";

export type ScrapeJobStatus = "queued" | "running" | "completed" | "failed";
export type ScrapeJobKind = "scrape" | "crawl";

export interface ScrapeJobRow {
  id: string;
  ownerId: string | null;
  url: string;
  status: ScrapeJobStatus;
  kind: ScrapeJobKind;
  pageCount: number;
  pageTotal: number;
  warning: string | null;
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
  CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  CREATE TABLE IF NOT EXISTS auth_rate_limits (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 1,
    resets_at TIMESTAMPTZ NOT NULL
  );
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
  ALTER TABLE jobs
    ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'scrape' CHECK (kind IN ('scrape', 'crawl')),
    ADD COLUMN IF NOT EXISTS page_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS page_total INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS warning TEXT,
    ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS documents JSONB NOT NULL DEFAULT '[]';
  CREATE INDEX IF NOT EXISTS idx_jobs_owner_created ON jobs(owner_id, created_at DESC, id DESC);
  UPDATE jobs SET page_count = 1, page_total = 1
    WHERE kind = 'scrape' AND status = 'completed' AND page_total = 0;
  -- One row per scraped page of a user's job, searchable with Postgres full-text search.
  CREATE TABLE IF NOT EXISTS pages (
    id BIGSERIAL PRIMARY KEY,
    job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    markdown TEXT NOT NULL,
    search TSVECTOR GENERATED ALWAYS AS (
      setweight(to_tsvector('english', left(title, 1000)), 'A') ||
      -- A tsvector is capped at 1 MB. 150k characters of worst-case text (unique
      -- 2-3 character CJK words) measured about 700 KB; English text is far smaller.
      setweight(to_tsvector('english', left(markdown, 150000)), 'B')
    ) STORED,
    UNIQUE (job_id, position)
  );
  CREATE INDEX IF NOT EXISTS idx_pages_search ON pages USING GIN (search);
  CREATE INDEX IF NOT EXISTS idx_pages_owner ON pages (owner_id);
`;

const SCHEMA_LOCK_KEY = "nex-scraper:schema";

export async function ensureSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(
      `SELECT pg_advisory_lock(hashtext('${SCHEMA_LOCK_KEY}')::bigint)`,
    );
    try {
      await client.query(JOBS_TABLE_DDL);
    } finally {
      await client.query(
        `SELECT pg_advisory_unlock(hashtext('${SCHEMA_LOCK_KEY}')::bigint)`,
      );
    }
  } finally {
    client.release();
  }
}

const COLUMNS =
  "id, owner_id, url, status, kind, page_count, page_total, warning, r2_bucket, r2_key, title, size_bytes, error, attempts, created_at, updated_at, finished_at";

function mapRow(row: Record<string, unknown>): ScrapeJobRow {
  return {
    id: row.id as string,
    ownerId: (row.owner_id as string | null) ?? null,
    url: row.url as string,
    status: row.status as ScrapeJobStatus,
    kind: row.kind as ScrapeJobKind,
    pageCount: row.page_count as number,
    pageTotal: row.page_total as number,
    warning: (row.warning as string | null) ?? null,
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

export interface StoredPage {
  url: string;
  title: string;
  markdown: string;
}

export interface CompletionResult {
  /** Pages saved for search and Q&A when the job belongs to a user. */
  pages?: StoredPage[];
  bucket: string;
  key: string;
  title?: string;
  sizeBytes: number;
  pageCount?: number;
  pageTotal?: number;
  warning?: string;
}

/** Longest warning or error text stored on a job. */
const MAX_MESSAGE_LENGTH = 1_000;
const capMessage = (text: string): string => text.slice(0, MAX_MESSAGE_LENGTH);

export class JobsRepository {
  constructor(private readonly pool: Pool) {}

  async createJob(
    url: string,
    client: Pool | PoolClient = this.pool,
    kind: ScrapeJobKind = "scrape",
    ownerId?: string,
  ): Promise<ScrapeJobRow> {
    const result = await client.query(
      `INSERT INTO jobs (url, kind, owner_id) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
      [url, kind, ownerId ?? null],
    );
    return mapRow(result.rows[0]);
  }

  async getJobById(id: string, ownerId?: string): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(
      `SELECT ${COLUMNS} FROM jobs WHERE id = $1 AND ($2::uuid IS NULL OR owner_id = $2)`,
      [id, ownerId ?? null],
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async listRecentJobs(
    ownerId?: string,
    offset = 0,
    limit = 25,
  ): Promise<ScrapeJobRow[]> {
    const result = await this.pool.query(
      `SELECT ${COLUMNS} FROM jobs WHERE ($1::uuid IS NULL OR owner_id = $1) ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [ownerId ?? null, limit, offset],
    );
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query<{ owner_id: string | null }>(
        `UPDATE jobs
         SET status = 'completed',
             r2_bucket = $2,
             r2_key = $3,
             title = $4,
             size_bytes = $5,
             page_count = $6, page_total = $7, warning = $8,
             error = NULL,
             finished_at = now(),
             updated_at = now()
         WHERE id = $1 AND status = 'running'
         RETURNING owner_id`,
        [
          id,
          result.bucket,
          result.key,
          result.title ?? null,
          result.sizeBytes,
          result.pageCount ?? 1,
          result.pageTotal ?? 1,
          result.warning ? capMessage(result.warning) : null,
        ],
      );
      const ownerId = updated.rows[0]?.owner_id;
      if (ownerId && result.pages?.length) await insertPages(client, id, ownerId, result.pages);
      await client.query('COMMIT');
      return updated.rowCount === 1;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  /** Owned, completed jobs saved before their pages were stored in Postgres. */
  async jobsMissingPages(skip: string[] = [], limit = 50): Promise<Array<{ id: string; ownerId: string; url: string; title: string | null; bucket: string; key: string; documents: Array<{ key: string; url: string; title: string }> }>> {
    const result = await this.pool.query(
      `SELECT j.id, j.owner_id, j.url, j.title, j.r2_bucket, j.r2_key, j.documents FROM jobs j
       WHERE j.owner_id IS NOT NULL AND j.status = 'completed' AND j.r2_bucket IS NOT NULL AND j.r2_key IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM pages p WHERE p.job_id = j.id) AND j.id <> ALL($1::uuid[])
       ORDER BY j.finished_at DESC LIMIT $2`,
      [skip, limit],
    );
    return result.rows.map(row => ({
      id: row.id, ownerId: row.owner_id, url: row.url, title: row.title,
      bucket: row.r2_bucket, key: row.r2_key, documents: Array.isArray(row.documents) ? row.documents : [],
    }));
  }

  async savePages(jobId: string, ownerId: string, pages: StoredPage[]): Promise<void> {
    await insertPages(this.pool, jobId, ownerId, pages);
  }

  async updateCrawlProgress(id: string, completed: number): Promise<void> {
    const result = await this.pool.query(
      `UPDATE jobs SET page_count = $2, updated_at = now()
       WHERE id = $1 AND status = 'running'`,
      [id, completed],
    );
    if (result.rowCount !== 1)
      throw new Error(`Job ${id} is no longer running`);
  }

  async markFailed(id: string, error: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'running'`,
      [id, capMessage(error)],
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

/** Postgres text cannot hold NUL characters, which scraped binary content sometimes contains. */
const withoutNul = (text: string): string => text.replace(/\u0000/g, '');

async function insertPages(client: Pool | PoolClient, jobId: string, ownerId: string, pages: StoredPage[]): Promise<void> {
  await client.query(
    `INSERT INTO pages (job_id, owner_id, position, url, title, markdown)
     SELECT $1, $2, p.position, p.url, p.title, p.markdown
     FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS p(url, title, markdown, position)
     ON CONFLICT (job_id, position) DO NOTHING`,
    [jobId, ownerId, ...(['url', 'title', 'markdown'] as const).map(field => pages.map(page => withoutNul(page[field])))],
  );
}
