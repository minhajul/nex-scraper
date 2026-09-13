import { Pool } from 'pg';

/**
 * Idempotent schema bootstrap — both the API and the worker run this on
 * startup, so no separate migration step is needed. Replace with real
 * migrations (node-pg-migrate / Prisma) once the schema grows beyond this.
 */
export const JOBS_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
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

export function createPool(connectionString: string): Pool {
  return new Pool({ connectionString, max: 5 });
}

export async function ensureSchema(pool: Pool): Promise<void> {
  await pool.query(JOBS_TABLE_DDL);
}
