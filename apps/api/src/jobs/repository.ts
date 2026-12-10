import { Pool, PoolClient } from 'pg';
import { MAX_JOB_ATTEMPTS, STALE_JOB_SECONDS } from './policy';

export type ScrapeJobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type ScrapeJobKind = 'scrape' | 'crawl' | 'upload';

export interface ScrapeJobRow {
  id: string;
  ownerId: string;
  url: string;
  status: ScrapeJobStatus;
  kind: ScrapeJobKind;
  pageCount: number;
  pageTotal: number;
  warning: string | null;
  title: string | null;
  /** For uploads: the original file name, its object key in RustFS, size and type. */
  fileName: string | null;
  fileKey: string | null;
  fileSize: number | null;
  fileType: string | null;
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
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'scrape'
      CONSTRAINT jobs_kind_check CHECK (kind IN ('scrape', 'crawl', 'upload')),
    url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued'
      CONSTRAINT jobs_status_check CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    title TEXT,
    page_count INTEGER NOT NULL DEFAULT 0,
    page_total INTEGER NOT NULL DEFAULT 0,
    warning TEXT,
    -- For uploads: the original file name, its object key in RustFS, size and type.
    file_name TEXT,
    file_key TEXT,
    file_size BIGINT,
    file_type TEXT,
    size_bytes INTEGER,
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status);
  CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_jobs_owner_created ON jobs(owner_id, created_at DESC, id DESC);
  -- The jobs table is the queue: workers claim the oldest queued row (see claimNextJob).
  CREATE INDEX IF NOT EXISTS idx_jobs_queued ON jobs (created_at, id) WHERE status = 'queued';
  -- Each user's unfinished jobs, which the per-user limit counts (an index-only scan).
  CREATE INDEX IF NOT EXISTS idx_jobs_owner_active ON jobs (owner_id, status) WHERE status IN ('queued', 'running');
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
  -- Saved Ask chats. job_id set: the chat is about that one scrape.
  CREATE TABLE IF NOT EXISTS chats (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id UUID REFERENCES jobs(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_chats_owner_updated ON chats (owner_id, updated_at DESC);
  CREATE TABLE IF NOT EXISTS chat_turns (
    chat_id UUID NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    citations JSONB NOT NULL DEFAULT '[]',
    source_ids TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (chat_id, position)
  );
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
  'id, owner_id, url, status, kind, page_count, page_total, warning, title, file_name, file_key, file_size, file_type, size_bytes, error, attempts, created_at, updated_at, finished_at';

function mapRow(row: Record<string, unknown>): ScrapeJobRow {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    url: row.url as string,
    status: row.status as ScrapeJobStatus,
    kind: row.kind as ScrapeJobKind,
    pageCount: row.page_count as number,
    pageTotal: row.page_total as number,
    warning: (row.warning as string | null) ?? null,
    title: (row.title as string | null) ?? null,
    fileName: (row.file_name as string | null) ?? null,
    fileKey: (row.file_key as string | null) ?? null,
    fileSize: row.file_size === null || row.file_size === undefined ? null : Number(row.file_size),
    fileType: (row.file_type as string | null) ?? null,
    sizeBytes: (row.size_bytes as number | null) ?? null,
    error: (row.error as string | null) ?? null,
    attempts: row.attempts as number,
    createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date,
    finishedAt: (row.finished_at as Date | null) ?? null,
  };
}

/** A file stored in RustFS for an upload job. */
export interface UploadedFile {
  name: string;
  key: string;
  size: number;
  type: string;
}

export interface StoredPage {
  url: string;
  title: string;
  markdown: string;
}

export interface CompletionResult {
  /** The job's content, none empty: one page for a single page or file, up to 25 for a crawl. */
  pages: StoredPage[];
  /** Size of the job's assembled Markdown (see jobMarkdown). */
  sizeBytes: number;
  title?: string;
  /** Pages a crawl attempted; otherwise the stored pages. */
  pageTotal?: number;
  warning?: string;
}

/** Statement timeout while saving a completed job and its pages. */
const COMPLETION_TIMEOUT = '60s';

/** Longest warning or error text stored on a job. */
const MAX_MESSAGE_LENGTH = 1_000;
const capMessage = (text: string): string => text.slice(0, MAX_MESSAGE_LENGTH);

export class JobsRepository {
  constructor(private readonly pool: Pool) {}

  async createJob(url: string, kind: ScrapeJobKind, ownerId: string, file?: UploadedFile): Promise<ScrapeJobRow> {
    const result = await this.pool.query(
      `INSERT INTO jobs (url, kind, owner_id, file_name, file_key, file_size, file_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
      [url, kind, ownerId, file?.name ?? null, file?.key ?? null, file?.size ?? null, file?.type ?? null],
    );
    return mapRow(result.rows[0]);
  }

  async getJobById(id: string, ownerId: string): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(`SELECT ${COLUMNS} FROM jobs WHERE id = $1 AND owner_id = $2`, [id, ownerId]);
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async listRecentJobs(ownerId: string, offset = 0, limit = 25): Promise<ScrapeJobRow[]> {
    const result = await this.pool.query(
      `SELECT ${COLUMNS} FROM jobs WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [ownerId, limit, offset],
    );
    return result.rows.map(mapRow);
  }

  /** How many jobs the owner has queued or running (see MAX_ACTIVE_JOBS_PER_USER). */
  async countActiveJobs(ownerId: string): Promise<number> {
    const result = await this.pool.query(
      `SELECT count(*)::int AS active FROM jobs WHERE owner_id = $1 AND status IN ('queued', 'running')`,
      [ownerId],
    );
    return result.rows[0]?.active ?? 0;
  }

  /**
   * Marks the next queued job running and returns it, or null when none is queued.
   *
   * Fair across users: the oldest queued job whose owner has nothing running
   * yet, so one user's 20 queued scrapes don't hold up everyone else's. When
   * every owner with queued work already has a job running, the oldest queued
   * job overall. SKIP LOCKED lets several workers claim at once without ever
   * taking the same job (two may still start jobs of one owner together;
   * fairness is best effort, never a double claim).
   *
   * Plan (checked with EXPLAIN ANALYZE on Postgres 16, 200k jobs): each
   * subquery walks idx_jobs_queued in (created_at, id) order and stops at its
   * first match, as the single query before did. The NOT EXISTS is an anti
   * join against the running rows, read once through idx_jobs_status (one per
   * worker at most). COALESCE evaluates its arguments lazily, so the fallback
   * subquery only runs, and only locks a row, when no fair candidate was found
   * (its InitPlan shows "never executed" otherwise).
   */
  async claimNextJob(): Promise<ScrapeJobRow | null> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'running', attempts = attempts + 1, error = NULL,
           finished_at = NULL, updated_at = now()
       WHERE id = COALESCE(
         (SELECT q.id FROM jobs q
          WHERE q.status = 'queued'
            AND NOT EXISTS (SELECT 1 FROM jobs r WHERE r.owner_id = q.owner_id AND r.status = 'running')
          ORDER BY q.created_at, q.id LIMIT 1 FOR UPDATE SKIP LOCKED),
         (SELECT id FROM jobs WHERE status = 'queued'
          ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED))
       RETURNING ${COLUMNS}`,
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  /**
   * Stores a running job's result; false when the job is no longer running.
   * `attempt` is the job's `attempts` when it was claimed: a run the reaper
   * requeued, and another worker claimed again, can no longer write to the job.
   */
  async markCompleted(id: string, ownerId: string, attempt: number, result: CompletionResult): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Indexing up to 25 large pages can take longer than the pool's 5s
      // statement timeout; failing here would discard a finished crawl.
      await client.query(`SET LOCAL statement_timeout = '${COMPLETION_TIMEOUT}'`);
      const updated = await client.query(
        `UPDATE jobs
         SET status = 'completed',
             size_bytes = $2,
             title = $3,
             page_count = $4, page_total = $5, warning = $6,
             error = NULL,
             finished_at = now(),
             updated_at = now()
         WHERE id = $1 AND status = 'running' AND attempts = $7`,
        [
          id,
          result.sizeBytes,
          result.title ? withoutNul(result.title) : null,
          result.pages.length,
          result.pageTotal ?? result.pages.length,
          result.warning ? capMessage(withoutNul(result.warning)) : null,
          attempt,
        ],
      );
      if (updated.rowCount !== 1) {
        await client.query('ROLLBACK');
        return false;
      }
      if (result.pages.length) await insertPages(client, id, ownerId, result.pages);
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Deletes a job that isn't running, with its searchable pages and any chats
   * about it (both by cascade). Returns null when the owner has no such job. `fileKey` is the job's uploaded file, `fileInUse` whether another
   * job (a retry of the same upload) still points at it.
   */
  async deleteJob(
    id: string,
    ownerId: string,
  ): Promise<
    null | { deleted: false; status: ScrapeJobStatus } | { deleted: true; fileKey: string | null; fileInUse: boolean }
  > {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Locking the row keeps a worker from claiming the job while it is deleted.
      const found = await client.query(`SELECT status, file_key FROM jobs WHERE id = $1 AND owner_id = $2 FOR UPDATE`, [
        id,
        ownerId,
      ]);
      const job = found.rows[0];
      if (!job) {
        await client.query('ROLLBACK');
        return null;
      }
      if (job.status === 'running') {
        await client.query('ROLLBACK');
        return { deleted: false, status: job.status };
      }
      await client.query(`DELETE FROM jobs WHERE id = $1`, [id]);
      const fileKey = (job.file_key as string | null) ?? null;
      const inUse = fileKey
        ? (await client.query(`SELECT EXISTS (SELECT 1 FROM jobs WHERE file_key = $1) AS used`, [fileKey])).rows[0]
            .used === true
        : false;
      await client.query('COMMIT');
      return { deleted: true, fileKey, fileInUse: inUse };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  /** A job's status and kind with its pages in order, if it exists and belongs to the owner. */
  async getContent(
    id: string,
    ownerId: string,
  ): Promise<{ status: ScrapeJobStatus; kind: ScrapeJobKind; pages: StoredPage[] } | null> {
    const result = await this.pool.query(
      `SELECT j.status, j.kind, p.url, p.title, p.markdown
       FROM jobs j LEFT JOIN pages p ON p.job_id = j.id
       WHERE j.id = $1 AND j.owner_id = $2
       ORDER BY p.position`,
      [id, ownerId],
    );
    const [first] = result.rows;
    if (!first) return null;
    return {
      status: first.status,
      kind: first.kind,
      pages: result.rows
        .filter((row) => row.markdown !== null)
        .map((row) => ({ url: row.url, title: row.title, markdown: row.markdown })),
    };
  }

  async updateCrawlProgress(id: string, attempt: number, completed: number): Promise<void> {
    const result = await this.pool.query(
      `UPDATE jobs SET page_count = $2, updated_at = now()
       WHERE id = $1 AND status = 'running' AND attempts = $3`,
      [id, completed, attempt],
    );
    if (result.rowCount !== 1) throw new Error(`Job ${id} is no longer running`);
  }

  async markFailed(id: string, attempt: number, error: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'running' AND attempts = $3`,
      [id, capMessage(withoutNul(error)), attempt],
    );
    return result.rowCount === 1;
  }

  /**
   * Recovers running jobs that stopped reporting for STALE_JOB_SECONDS (their
   * worker was restarted or crashed). A job with attempts left goes back to the
   * queue with its progress reset, keeping its place (its created_at), so a
   * deploy that cuts a crawl reruns it. One interrupted MAX_JOB_ATTEMPTS times
   * is failed, so a job that keeps crashing the worker stops. Pages are only
   * written when a job completes, so an interrupted run leaves none behind.
   */
  async reapStaleRunning(): Promise<{ requeued: string[]; failed: string[] }> {
    const result = await this.pool.query(
      `UPDATE jobs
       SET status = CASE WHEN attempts < $2 THEN 'queued' ELSE 'failed' END,
           error = CASE WHEN attempts < $2 THEN NULL
                        ELSE 'Interrupted ' || attempts || ' times (worker restart or crash); not retried again' END,
           finished_at = CASE WHEN attempts < $2 THEN NULL ELSE now() END,
           page_count = CASE WHEN attempts < $2 THEN 0 ELSE page_count END,
           updated_at = now()
       WHERE status = 'running' AND updated_at < now() - ($1 * interval '1 second')
       RETURNING id, status`,
      [STALE_JOB_SECONDS, MAX_JOB_ATTEMPTS],
    );
    const ids = (status: ScrapeJobStatus) =>
      result.rows.filter((row) => row.status === status).map((row) => row.id as string);
    return { requeued: ids('queued'), failed: ids('failed') };
  }
}

/** Postgres text cannot hold NUL characters, which scraped binary content sometimes contains. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing NUL is the point.
const withoutNul = (text: string): string => text.replace(/\u0000/g, '');

async function insertPages(
  client: Pool | PoolClient,
  jobId: string,
  ownerId: string,
  pages: StoredPage[],
): Promise<void> {
  await client.query(
    `INSERT INTO pages (job_id, owner_id, position, url, title, markdown)
     SELECT $1, $2, p.position, p.url, p.title, p.markdown
     FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS p(url, title, markdown, position)
     ON CONFLICT (job_id, position) DO NOTHING`,
    [
      jobId,
      ownerId,
      ...(['url', 'title', 'markdown'] as const).map((field) => pages.map((page) => withoutNul(page[field]))),
    ],
  );
}
