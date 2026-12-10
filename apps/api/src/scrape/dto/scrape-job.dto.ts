import type { JobAccepted, JobResponse } from '@nex/shared';
import { ScrapeJobRow } from '../../jobs/repository';

/** The 202 answer for a newly queued job, with where to poll it. */
export function toAcceptedResponse(job: ScrapeJobRow): JobAccepted {
  return { id: job.id, status: job.status, url: job.url, statusUrl: `/api/scrape/${job.id}` };
}

export function toJobResponse(row: ScrapeJobRow): JobResponse {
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
