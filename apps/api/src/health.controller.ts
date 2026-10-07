import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import { JobsService } from './scrape/jobs.service';

@Controller('health')
export class HealthController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  check(): { status: string } {
    return { status: 'ok' };
  }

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
