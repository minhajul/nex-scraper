import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyGuard } from '../auth/api-key.guard';
import { ScrapeRequestDto } from './dto/scrape-request.dto';
import { ScrapeAcceptedResponse, ScrapeJobResponse, toJobResponse } from './dto/scrape-job.dto';
import { JobsService } from './jobs.service';

// Health endpoints stay outside this guard: Kubernetes probes cannot
// authenticate, and /health is deliberately dependency-free.
@Controller('api')
@UseGuards(ApiKeyGuard)
export class ScrapeController {
  constructor(private readonly jobs: JobsService) {}

  /**
   * POST /api/scrape { "url": "https://example.com/article" }
   *
   * Creates a scrape job and returns immediately — the worker processes it
   * (Firecrawl scrape -> markdown upload to R2 -> job row update) without
   * holding this connection open. Poll GET /api/scrape/:id for progress
   * and the stored object key.
   */
  @Post('scrape')
  @HttpCode(HttpStatus.ACCEPTED)
  async scrape(@Body() dto: ScrapeRequestDto): Promise<ScrapeAcceptedResponse> {
    const job = await this.jobs.enqueueScrape(dto.url);
    return {
      id: job.id,
      status: job.status,
      url: job.url,
      statusUrl: `/api/scrape/${job.id}`,
    };
  }

  /** GET /api/scrape/:id — current status of a scrape job. */
  @Get('scrape/:id')
  async status(@Param('id', ParseUUIDPipe) id: string): Promise<ScrapeJobResponse> {
    const job = await this.jobs.getJob(id);
    if (!job) {
      throw new NotFoundException(`Scrape job ${id} not found`);
    }
    return toJobResponse(job);
  }
}
