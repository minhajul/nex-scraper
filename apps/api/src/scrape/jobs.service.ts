import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss } from 'pg-boss';
import { Pool } from 'pg';
import { ensureSchema, JobsRepository, ScrapeJobRow } from '../jobs/repository';
import {
  DATABASE_TIMEOUT_MS, ensureScrapeQueue, SCRAPE_QUEUE, SCRAPE_QUEUE_OPTIONS,
} from '../jobs/policy';

/**
 * Owns the scrape-job domain: the durable `jobs` table and the pg-boss
 * queue used to hand work to the worker. The API never scrapes itself —
 * it accepts a request, persists a job, publishes it and returns 202.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private pool!: Pool;
  private boss!: PgBoss;
  private repository!: JobsRepository;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const connectionString = this.config.getOrThrow<string>('DATABASE_URL');

    this.pool = new Pool({
      connectionString, connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
      statement_timeout: DATABASE_TIMEOUT_MS,
    });
    await ensureSchema(this.pool);
    this.repository = new JobsRepository(this.pool);

    this.boss = new PgBoss({ connectionString, connectionTimeoutMillis: DATABASE_TIMEOUT_MS });
    this.boss.on('error', (error: Error) => this.logger.error(`pg-boss: ${error.message}`));
    await this.boss.start();
    await ensureScrapeQueue(this.boss);
    this.logger.log(`Scrape queue "${SCRAPE_QUEUE}" ready (pg-boss)`);
  }

  async enqueueScrape(url: string): Promise<ScrapeJobRow> {
    const job = await this.repository.createJob(url);
    try {
      await this.boss.send(SCRAPE_QUEUE, { jobId: job.id }, SCRAPE_QUEUE_OPTIONS);
      this.logger.log(`Enqueued scrape job ${job.id} for ${url}`);
      return job;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      // Never leave a row stuck in 'queued' when delivery failed.
      await this.repository.markFailed(job.id, `Queue unavailable: ${reason}`, 'queued');
      throw new HttpException(
        `Failed to enqueue scrape job: ${reason}`,
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  async getJob(id: string): Promise<ScrapeJobRow | null> {
    return this.repository.getJobById(id);
  }

  /** Readiness signal: is Postgres reachable right now (2s budget)? */
  async isDbReady(): Promise<boolean> {
    const timeout = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('db health check timed out')), 2_000);
      timer.unref();
    });
    try {
      await Promise.race([this.pool.query('SELECT 1'), timeout]);
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.boss?.stop().catch(() => undefined);
    await this.pool?.end().catch(() => undefined);
  }
}
