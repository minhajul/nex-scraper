import {
  Body,
  ConflictException,
  Query,
  Req,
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
} from "@nestjs/common";
import { Type } from "class-transformer";
import { IsInt, Max, Min } from "class-validator";
import { ApiKeyGuard, AuthRequest } from "../auth/api-key.guard";
import { ScrapeRequestDto } from "./dto/scrape-request.dto";
import {
  ScrapeAcceptedResponse,
  ScrapeJobResponse,
  toJobResponse,
} from "./dto/scrape-job.dto";
import { JobsService } from "./jobs.service";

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

@Controller("api")
@UseGuards(ApiKeyGuard)
export class ScrapeController {
  constructor(private readonly jobs: JobsService) {}

  @Get("scrape")
  @Header("Cache-Control", "no-store")
  async recent(
    @Req() request: AuthRequest,
    @Query() query: ListQuery,
  ): Promise<ScrapeJobResponse[]> {
    return (
      await this.jobs.listRecentJobs(
        request.user?.id,
        query.offset,
        query.limit,
      )
    ).map(toJobResponse);
  }

  @Get("scrape/:id/content")
  @Header("Cache-Control", "no-store")
  async content(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthRequest,
  ): Promise<{ markdown: string }> {
    return this.jobs.getContent(id, request.user?.id);
  }

  @Post("scrape")
  @HttpCode(HttpStatus.ACCEPTED)
  async scrape(
    @Body() dto: ScrapeRequestDto,
    @Req() request: AuthRequest,
  ): Promise<ScrapeAcceptedResponse> {
    const job = await this.jobs.enqueueScrape(
      dto.url,
      dto.mode,
      request.user?.id,
    );
    return {
      id: job.id,
      status: job.status,
      url: job.url,
      statusUrl: `/api/scrape/${job.id}`,
    };
  }

  @Post("scrape/:id/retry")
  @HttpCode(HttpStatus.ACCEPTED)
  async retry(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthRequest,
  ): Promise<ScrapeAcceptedResponse> {
    const previous = await this.jobs.getJob(id, request.user?.id);
    if (!previous) throw new NotFoundException("Scrape job not found");
    if (previous.status !== "failed")
      throw new ConflictException("Only failed scrapes can be retried");
    // An upload is converted again from the file already in storage.
    const file = previous.fileKey && previous.fileName && previous.fileType
      ? { name: previous.fileName, key: previous.fileKey, size: previous.fileSize ?? 0, type: previous.fileType }
      : undefined;
    const job = await this.jobs.enqueueScrape(
      previous.url,
      previous.kind,
      request.user?.id,
      file,
    );
    return {
      id: job.id,
      status: job.status,
      url: job.url,
      statusUrl: `/api/scrape/${job.id}`,
    };
  }

  @Get("scrape/:id")
  async status(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthRequest,
  ): Promise<ScrapeJobResponse> {
    const job = await this.jobs.getJob(id, request.user?.id);
    if (!job) {
      throw new NotFoundException(`Scrape job ${id} not found`);
    }
    return toJobResponse(job);
  }
}
