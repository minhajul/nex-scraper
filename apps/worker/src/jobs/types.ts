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
