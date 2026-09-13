import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import { JobsService } from './scrape/jobs.service';

@Controller('health')
export class HealthController {
  constructor(private readonly jobs: JobsService) {}

  /** Liveness: the process is up. Deliberately dependency-free — a DB
   *  outage must not cause a restart loop, only readiness failure. */
  @Get()
  check(): { status: string } {
    return { status: 'ok' };
  }

  /** Readiness: Postgres reachable. A 503 here removes the pod from the
   *  Service endpoints (traffic stops) without restarting it. */
  @Get('ready')
  async ready(): Promise<{ status: string; db: string }> {
    const dbUp = await this.jobs.isDbReady();
    if (!dbUp) {
      throw new HttpException(
        { status: 'error', db: 'down' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return { status: 'ok', db: 'up' };
  }
}
