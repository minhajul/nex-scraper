import { ScrapeJobRow } from '../../jobs/repository';

export interface ScrapeAcceptedResponse {
  id: string;
  status: string;
  url: string;
  statusUrl: string;
}

export interface ScrapeJobResponse {
  id: string;
  url: string;
  status: ScrapeJobRow['status'];
  kind: ScrapeJobRow['kind'];
  pageCount: number;
  pageTotal: number;
  warning: string | null;
  title: string | null;
  r2Bucket: string | null;
  r2Key: string | null;
  sizeBytes: number | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export function toJobResponse(row: ScrapeJobRow): ScrapeJobResponse {
  return {
    id: row.id,
    url: row.url,
    status: row.status,
    kind: row.kind,
    pageCount: row.pageCount,
    pageTotal: row.pageTotal,
    warning: row.warning,
    title: row.title,
    r2Bucket: row.r2Bucket,
    r2Key: row.r2Key,
    sizeBytes: row.sizeBytes,
    error: row.error,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}
