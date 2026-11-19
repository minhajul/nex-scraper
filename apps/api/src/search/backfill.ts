import { JobsRepository, StoredPage } from '../jobs/repository';
import { R2Storage } from '../storage/r2.storage';

/**
 * Copies the Markdown of owned jobs completed before pages were stored in
 * Postgres from R2 into the pages table, so they become searchable. Uses the
 * per-page files when the job recorded them, otherwise the job's whole file.
 */
export async function backfillPages(
  repository: Pick<JobsRepository, 'jobsMissingPages' | 'savePages'>,
  storage: Pick<R2Storage, 'getText'>,
  onError: (message: string) => void,
): Promise<number> {
  let saved = 0;
  // Every job tried in this run, so a failing job is not fetched again and the loop always ends.
  const tried: string[] = [];
  for (let batch = await repository.jobsMissingPages(tried); batch.length; batch = await repository.jobsMissingPages(tried)) {
    for (const job of batch) {
      tried.push(job.id);
      try {
        const pages: StoredPage[] = job.documents.length
          ? await Promise.all(job.documents.map(async document => ({
            url: document.url, title: document.title, markdown: await storage.getText(job.bucket, document.key),
          })))
          : [{ url: job.url, title: job.title ?? job.url, markdown: await storage.getText(job.bucket, job.key) }];
        await repository.savePages(job.id, job.ownerId, pages);
        saved++;
      } catch (error) {
        onError(`Could not backfill pages for job ${job.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return saved;
}
