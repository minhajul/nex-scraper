import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PoolClient } from "pg";
import { ScrapeJobKind, ScrapeJobRow } from "../jobs/repository";
import { JobsRuntime, openJobsRuntime } from "../jobs/runtime";
import {
  CRAWL_QUEUE_OPTIONS,
  SCRAPE_QUEUE,
  SCRAPE_QUEUE_OPTIONS,
} from "../jobs/policy";
import { R2Storage } from "../storage/r2.storage";

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private runtime!: JobsRuntime;
  private storage?: R2Storage;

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

  async getContent(
    id: string,
    ownerId?: string,
  ): Promise<{ markdown: string }> {
    const job = await this.getJob(id, ownerId);
    if (!job) throw new NotFoundException("Scrape job not found");
    if (job.status !== "completed" || !job.r2Bucket || !job.r2Key) {
      throw new ConflictException(
        "Content is available after the job completes",
      );
    }
    const endpoint = this.config.get<string>("S3_ENDPOINT");
    const accessKeyId = this.config.get<string>("S3_ACCESS_KEY_ID");
    const secretAccessKey = this.config.get<string>("S3_SECRET_ACCESS_KEY");
    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException(
        "Object storage is not configured for the API",
      );
    }
    this.storage ??= new R2Storage({
      endpoint,
      accessKeyId,
      secretAccessKey,
      bucket: job.r2Bucket,
    });
    try {
      return { markdown: await this.storage.getText(job.r2Bucket, job.r2Key) };
    } catch (error) {
      this.logger.error(
        `Failed to read content for job ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException(
        "Stored content is unavailable. Try again shortly.",
      );
    }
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
    this.storage?.close();
    await this.runtime
      ?.close()
      .catch((error: Error) =>
        this.logger.error(`Shutdown failed: ${error.message}`),
      );
  }
}
