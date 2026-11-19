import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiKeyGuard, AuthRequest } from '../auth/api-key.guard';
import { SearchService } from './search.service';
import { ChatsService } from './chats.service';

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

  /** Continue this saved chat; without it a new chat is started. */
  @IsOptional()
  @IsUUID()
  chatId?: string;

  /** For a new chat: limit it to one scrape (job id). A saved chat keeps its own scope. */
  @IsOptional()
  @IsUUID()
  jobId?: string;
}

export class ListChatsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @IsUUID()
  ownerId?: string;
}

@Controller('api')
@UseGuards(ApiKeyGuard)
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly chatsService: ChatsService,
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

  /** Ask a question in a saved chat; the answer includes the chat's id. */
  @Post('ask')
  @Post('search/ask')
  @HttpCode(200)
  ask(
    @Body() body: AskDto,
    @Req() request: AuthRequest,
    @Headers('x-owner-id') ownerHeader?: string,
  ) {
    const ownerId = this.resolveOwner(body?.ownerId, request, ownerHeader);
    return this.chatsService.ask(body.question, ownerId, { chatId: body.chatId, jobId: body.jobId, topK: body.topK });
  }

  /** The owner's saved chats, most recently used first. */
  @Get('chats')
  listChats(
    @Query() query: ListChatsDto,
    @Req() request: AuthRequest,
    @Headers('x-owner-id') ownerHeader?: string,
  ) {
    const ownerId = this.resolveOwner(query?.ownerId, request, ownerHeader);
    return this.chatsService.list(ownerId, query.limit, query.offset);
  }

  @Get('chats/:id')
  async getChat(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthRequest,
    @Headers('x-owner-id') ownerHeader?: string,
  ) {
    const chat = await this.chatsService.get(this.resolveOwner(undefined, request, ownerHeader), id);
    if (!chat) throw new NotFoundException('Chat not found');
    return chat;
  }

  @Delete('chats/:id')
  @HttpCode(204)
  async deleteChat(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthRequest,
    @Headers('x-owner-id') ownerHeader?: string,
  ) {
    await this.chatsService.delete(this.resolveOwner(undefined, request, ownerHeader), id);
  }
}
