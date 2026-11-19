import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiKeyGuard, AuthRequest } from '../auth/api-key.guard';
import { SearchService } from './search.service';
import { AskService, MAX_SCRAPE_PAGES } from './ask.service';

export class SearchDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  query!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @IsUUID()
  ownerId?: string;
}

/** An earlier question and answer of the chat, sent back by the client. */
export class AskTurnDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  question!: string;

  /**
   * Up to max_tokens (16000) of answer text, plus citation markers and the
   * cut-off note, with room to spare so a long answer never blocks the chat.
   */
  @IsString()
  @MinLength(1)
  @MaxLength(100000)
  answer!: string;

  /** One turn attaches at most a whole scrape's pages. */
  @IsArray()
  @ArrayMaxSize(MAX_SCRAPE_PAGES)
  @Matches(/^\d{1,18}$/, { each: true })
  sourceIds!: string[];
}

export class AskDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  question!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  topK?: number;

  @IsOptional()
  @IsUUID()
  ownerId?: string;

  /** Limit the chat to one scrape (job id). */
  @IsOptional()
  @IsUUID()
  jobId?: string;

  /** Earlier turns of the chat, oldest first. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AskTurnDto)
  history?: AskTurnDto[];
}

@Controller('api')
@UseGuards(ApiKeyGuard)
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly askService?: AskService,
  ) {}

  private resolveOwner(bodyOwner?: string, req?: AuthRequest, headerOwner?: string): string {
    const explicit = bodyOwner ?? (headerOwner?.trim() || undefined);
    const ownerId = req?.user?.id ?? (req?.isOperator ? explicit : undefined);
    if (!ownerId) {
      throw new UnauthorizedException(
        req?.isOperator
          ? 'Operator requests must specify an ownerId or X-Owner-Id header.'
          : 'Sign in to search your documents.',
      );
    }
    return ownerId;
  }

  @Post('search')
  @HttpCode(200)
  search(
    @Body() body: SearchDto,
    @Req() request: AuthRequest,
    @Headers('x-owner-id') ownerHeader?: string,
  ) {
    const ownerId = this.resolveOwner(body?.ownerId, request, ownerHeader);
    return this.searchService.search(body.query, ownerId, body.limit);
  }

  @Post('ask')
  @Post('search/ask')
  @HttpCode(200)
  ask(
    @Body() body: AskDto,
    @Req() request: AuthRequest,
    @Headers('x-owner-id') ownerHeader?: string,
  ) {
    if (!this.askService) {
      throw new UnauthorizedException('Ask service is not available');
    }
    const ownerId = this.resolveOwner(body?.ownerId, request, ownerHeader);
    return this.askService.ask(body.question, ownerId, body.topK, body.history, body.jobId);
  }
}
