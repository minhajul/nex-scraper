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
  /** For uploads: the original file name and its size in bytes. */
  fileName: string | null;
  fileSize: number | null;
  sizeBytes: number | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

/** The 202 answer for a newly queued job, with where to poll it. */
export function toAcceptedResponse(job: ScrapeJobRow): ScrapeAcceptedResponse {
  return { id: job.id, status: job.status, url: job.url, statusUrl: `/api/scrape/${job.id}` };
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
    fileName: row.fileName,
    fileSize: row.fileSize,
    sizeBytes: row.sizeBytes,
    error: row.error,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}
