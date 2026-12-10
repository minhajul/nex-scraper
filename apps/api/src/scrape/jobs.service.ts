import {
  ConflictException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { JobContent } from '@nex/shared';
import { jobMarkdown } from '../jobs/content';
import { MAX_ACTIVE_JOBS_PER_USER } from '../jobs/policy';
import { ScrapeJobKind, ScrapeJobRow, UploadedFile } from '../jobs/repository';
import { JobsRuntime, openJobsRuntime } from '../jobs/runtime';
import { errorMessage } from '../logger';

/** Why a new job is refused once the owner has `active` jobs waiting (see MAX_ACTIVE_JOBS_PER_USER). */
export const tooManyWaiting = (active: number) => `You have ${active} scrapes waiting. Let some finish first.`;

@Injectable()
export class JobsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(JobsService.name);
  private runtime!: JobsRuntime;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const connectionString = this.config.getOrThrow<string>('DATABASE_URL');

    this.runtime = await openJobsRuntime(connectionString, (message) => this.logger.error(message));
  }

  /** How many jobs the owner has queued or running; 502 when they can't be counted. */
  async countActiveJobs(ownerId: string): Promise<number> {
    try {
      return await this.runtime.repository.countActiveJobs(ownerId);
    } catch (error) {
      this.logger.error(`Failed to count active jobs: ${errorMessage(error)}`);
      throw new HttpException('Failed to enqueue scrape job', HttpStatus.BAD_GATEWAY);
    }
  }

  /**
   * Refuses with 429 when the owner already has MAX_ACTIVE_JOBS_PER_USER jobs
   * queued or running. Call it before a new scrape or retry (uploads count
   * once per request instead). Two requests at the same moment can each pass,
   * so the limit can be overshot by a job or two.
   */
  async assertCanQueue(ownerId: string): Promise<void> {
    const active = await this.countActiveJobs(ownerId);
    if (active >= MAX_ACTIVE_JOBS_PER_USER)
      throw new HttpException(tooManyWaiting(active), HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Saves a queued job; a worker picks it up from the jobs table. */
  async enqueueScrape(url: string, kind: ScrapeJobKind, ownerId: string, file?: UploadedFile): Promise<ScrapeJobRow> {
    try {
      const job = await this.runtime.repository.createJob(url, kind, ownerId, file);
      this.logger.log(`Queued scrape job ${job.id} for ${url}`);
      return job;
    } catch (error) {
      const reason = errorMessage(error);
      this.logger.error(`Failed to queue scrape: ${reason}`);
      throw new HttpException('Failed to enqueue scrape job', HttpStatus.BAD_GATEWAY);
    }
  }

  get pool() {
    return this.runtime.pool;
  }

  async getJob(id: string, ownerId: string): Promise<ScrapeJobRow | null> {
    return this.runtime.repository.getJobById(id, ownerId);
  }

  async listRecentJobs(ownerId: string, offset = 0, limit = 25): Promise<ScrapeJobRow[]> {
    return this.runtime.repository.listRecentJobs(ownerId, offset, limit);
  }

  deleteJob(id: string, ownerId: string) {
    return this.runtime.repository.deleteJob(id, ownerId);
  }

  async getContent(id: string, ownerId: string): Promise<JobContent> {
    const job = await this.runtime.repository.getContent(id, ownerId);
    if (!job) throw new NotFoundException('Scrape job not found');
    if (job.status !== 'completed') {
      throw new ConflictException('Content is available after the job completes');
    }
    if (!job.pages.length) {
      throw new GoneException('The content of this scrape is no longer available. Scrape the page again to get it.');
    }
    return { markdown: jobMarkdown(job.kind, job.pages) };
  }

  async isDbReady(): Promise<boolean> {
    const timeout = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('db health check timed out')), 2_000);
      timer.unref();
    });
    try {
      await Promise.race([this.runtime.pool.query('SELECT 1'), timeout]);
      return true;
    } catch {
      return false;
    }
  }

  /** Nest runs this after closing the HTTP server, so requests in flight can still use the pool. */
  async onApplicationShutdown(): Promise<void> {
    await this.runtime?.close().catch((error: Error) => this.logger.error(`Shutdown failed: ${error.message}`));
  }
}
