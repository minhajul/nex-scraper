import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Header,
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

@Controller('api')
@UseGuards(ApiKeyGuard)
export class ScrapeController {
  constructor(private readonly jobs: JobsService) {}

  @Get('scrape')
  @Header('Cache-Control', 'no-store')
  async recent(): Promise<ScrapeJobResponse[]> {
    return (await this.jobs.listRecentJobs()).map(toJobResponse);
  }

  @Get('scrape/:id/content')
  @Header('Cache-Control', 'no-store')
  async content(@Param('id', ParseUUIDPipe) id: string): Promise<{ markdown: string }> {
    return this.jobs.getContent(id);
  }

  @Post('scrape')
  @HttpCode(HttpStatus.ACCEPTED)
  async scrape(@Body() dto: ScrapeRequestDto): Promise<ScrapeAcceptedResponse> {
    const job = await this.jobs.enqueueScrape(dto.url, dto.mode);
    return {
      id: job.id,
      status: job.status,
      url: job.url,
      statusUrl: `/api/scrape/${job.id}`,
    };
  }

  @Get('scrape/:id')
  async status(@Param('id', ParseUUIDPipe) id: string): Promise<ScrapeJobResponse> {
    const job = await this.jobs.getJob(id);
    if (!job) {
      throw new NotFoundException(`Scrape job ${id} not found`);
    }
    return toJobResponse(job);
  }
}
