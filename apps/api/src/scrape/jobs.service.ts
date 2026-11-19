import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ConflictException,
  GoneException,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PoolClient } from "pg";
import { ScrapeJobKind, ScrapeJobRow, UploadedFile } from "../jobs/repository";
import { JobsRuntime, openJobsRuntime } from "../jobs/runtime";
import {
  CRAWL_QUEUE_OPTIONS,
  SCRAPE_QUEUE,
  SCRAPE_QUEUE_OPTIONS,
} from "../jobs/policy";

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private runtime!: JobsRuntime;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const connectionString = this.config.getOrThrow<string>("DATABASE_URL");

    this.runtime = await openJobsRuntime(connectionString, (message) =>
      this.logger.error(message),
    );
    this.logger.log(`Scrape queue "${SCRAPE_QUEUE}" ready (pg-boss)`);
  }

  async enqueueScrape(
    url: string,
    kind: ScrapeJobKind = "scrape",
    ownerId?: string,
    file?: UploadedFile,
  ): Promise<ScrapeJobRow> {
    let client: PoolClient | undefined;
    try {
      client = await this.runtime.pool.connect();
      await client.query("BEGIN");
      const job = await this.runtime.repository.createJob(
        url,
        client,
        kind,
        ownerId,
        file,
      );

      const transactionClient = client;
      const messageId = await this.runtime.boss.send(
        SCRAPE_QUEUE,
        { jobId: job.id },
        {
          ...(kind === "crawl" ? CRAWL_QUEUE_OPTIONS : SCRAPE_QUEUE_OPTIONS),
          db: {
            executeSql: (sql, values) => transactionClient.query(sql, values),
          },
        },
      );
      if (!messageId) throw new Error("Queue did not accept the scrape job");
      await client.query("COMMIT");
      this.logger.log(`Enqueued scrape job ${job.id} for ${url}`);
      return job;
    } catch (error) {
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch {
          client.release(true);
          client = undefined;
        }
      }
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to enqueue scrape: ${reason}`);
      throw new HttpException(
        "Failed to enqueue scrape job",
        HttpStatus.BAD_GATEWAY,
      );
    } finally {
      client?.release();
    }
  }

  get pool() {
    return this.runtime.pool;
  }

  async getJob(id: string, ownerId?: string): Promise<ScrapeJobRow | null> {
    return this.runtime.repository.getJobById(id, ownerId);
  }

  async listRecentJobs(
    ownerId?: string,
    offset = 0,
    limit = 25,
  ): Promise<ScrapeJobRow[]> {
    return this.runtime.repository.listRecentJobs(ownerId, offset, limit);
  }

  deleteJob(id: string, ownerId?: string) {
    return this.runtime.repository.deleteJob(id, ownerId);
  }

  async getContent(
    id: string,
    ownerId?: string,
  ): Promise<{ markdown: string }> {
    const job = await this.runtime.repository.getMarkdown(id, ownerId);
    if (!job) throw new NotFoundException("Scrape job not found");
    if (job.status !== "completed") {
      throw new ConflictException(
        "Content is available after the job completes",
      );
    }
    if (job.markdown === null) {
      // Completed before Markdown moved into Postgres and never copied over.
      throw new GoneException(
        "The content of this scrape is no longer available. Scrape the page again to get it.",
      );
    }
    return { markdown: job.markdown };
  }

  async isDbReady(): Promise<boolean> {
    const timeout = new Promise<never>((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error("db health check timed out")),
        2_000,
      );
      timer.unref();
    });
    try {
      await Promise.race([this.runtime.pool.query("SELECT 1"), timeout]);
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.runtime
      ?.close()
      .catch((error: Error) =>
        this.logger.error(`Shutdown failed: ${error.message}`),
      );
  }
}
