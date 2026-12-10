import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { JobAccepted, JobContent, JobResponse } from '@nex/shared';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import type { FastifyReply } from 'fastify';
import { AuthRequest, SessionGuard } from '../auth/session.guard';
import { errorMessage } from '../logger';
import { StorageService } from '../storage/storage.service';
import { isPublicHttpUrl, publicUrlMessage } from './dto/is-public-url.validator';
import { toAcceptedResponse, toJobResponse } from './dto/scrape-job.dto';
import { ScrapeRequestDto } from './dto/scrape-request.dto';
import { JobsService } from './jobs.service';

class ListQuery {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000000)
  offset = 0;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
}

@Controller('api')
@UseGuards(SessionGuard)
export class ScrapeController {
  private readonly logger = new Logger(ScrapeController.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Deletes a scrape: its Markdown, search pages and any chats about it, and
   * for an upload the stored file (unless a retry of it still uses the file).
   * A running scrape can't be deleted until it finishes.
   */
  @Delete('scrape/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthRequest): Promise<void> {
    const result = await this.jobs.deleteJob(id, request.user.id);
    if (!result) throw new NotFoundException('Scrape job not found');
    if (!result.deleted) {
      throw new ConflictException('This scrape is still running. Delete it once it has finished.');
    }
    if (result.fileKey && !result.fileInUse) {
      // The scrape is already gone; a leftover file is logged, not an error for the user.
      await this.storage
        .get()
        ?.delete(result.fileKey)
        .catch((error: unknown) => this.logger.warn(`Could not delete ${result.fileKey}: ${errorMessage(error)}`));
    }
  }

  @Get('scrape')
  @Header('Cache-Control', 'no-store')
  async recent(@Req() request: AuthRequest, @Query() query: ListQuery): Promise<JobResponse[]> {
    return (await this.jobs.listRecentJobs(request.user.id, query.offset, query.limit)).map(toJobResponse);
  }

  /** The job's Markdown as JSON, or with ?download=1 as a .md file. */
  @Get('scrape/:id/content')
  @Header('Cache-Control', 'no-store')
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthRequest,
    @Query('download') download: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<JobContent | string> {
    const content = await this.jobs.getContent(id, request.user.id);
    if (download !== '1') return content;
    reply
      .header('Content-Type', 'text/markdown; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="scrape-${id}.md"`);
    return content.markdown;
  }

  @Post('scrape')
  @HttpCode(HttpStatus.ACCEPTED)
  async scrape(@Body() dto: ScrapeRequestDto, @Req() request: AuthRequest): Promise<JobAccepted> {
    await this.jobs.assertCanQueue(request.user.id);
    const job = await this.jobs.enqueueScrape(dto.url, dto.mode ?? 'scrape', request.user.id);
    return toAcceptedResponse(job);
  }

  @Post('scrape/:id/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  async retry(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthRequest): Promise<JobAccepted> {
    const previous = await this.jobs.getJob(id, request.user.id);
    if (!previous) throw new NotFoundException('Scrape job not found');
    if (previous.status !== 'failed') throw new ConflictException('Only failed scrapes can be retried');
    // An upload is converted again from the file already in storage.
    const file =
      previous.fileKey && previous.fileName && previous.fileType
        ? { name: previous.fileName, key: previous.fileKey, size: previous.fileSize ?? 0, type: previous.fileType }
        : undefined;
    // A URL is checked again: what its host resolves to, or the rules, may have changed since.
    if (!file && !(await isPublicHttpUrl(previous.url))) throw new BadRequestException([publicUrlMessage('url')]);
    await this.jobs.assertCanQueue(request.user.id);
    const job = await this.jobs.enqueueScrape(previous.url, previous.kind, request.user.id, file);
    return toAcceptedResponse(job);
  }

  @Get('scrape/:id')
  async status(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthRequest): Promise<JobResponse> {
    const job = await this.jobs.getJob(id, request.user.id);
    if (!job) {
      throw new NotFoundException(`Scrape job ${id} not found`);
    }
    return toJobResponse(job);
  }
}
