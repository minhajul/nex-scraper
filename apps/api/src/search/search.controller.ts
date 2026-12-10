import type { ServerResponse } from 'node:http';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { AskResponse, ChatSummary, SavedChat, SearchResponse } from '@nex/shared';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { FastifyReply } from 'fastify';
import { AuthRequest, SessionGuard } from '../auth/session.guard';
import { ChatsService } from './chats.service';
import { SearchService } from './search.service';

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
}

/**
 * Aborts once the client has gone: its connection closed before the response
 * was sent. A response that was sent normally never aborts it.
 * Fastify's request.signal won't do: it aborts as soon as the request body has been read (Fastify 5.12).
 */
export function clientGone(response: ServerResponse): AbortSignal {
  const controller = new AbortController();
  const check = () => {
    if (!response.writableFinished) controller.abort();
  };
  if (response.destroyed) check();
  else response.once('close', check);
  return controller.signal;
}

@Controller('api')
@UseGuards(SessionGuard)
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly chatsService: ChatsService,
  ) {}

  @Post('search')
  @HttpCode(200)
  search(@Body() body: SearchDto, @Req() request: AuthRequest): Promise<SearchResponse> {
    const ownerId = request.user.id;
    return this.searchService.search(body.query, ownerId, body.limit);
  }

  /**
   * Ask a question in a saved chat; the answer includes the chat's id. If the
   * client disconnects first, Claude is stopped and nothing is saved.
   */
  @Post('ask')
  @HttpCode(200)
  ask(
    @Body() body: AskDto,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AskResponse> {
    const ownerId = request.user.id;
    return this.chatsService.ask(body.question, ownerId, {
      chatId: body.chatId,
      jobId: body.jobId,
      topK: body.topK,
      signal: clientGone(reply.raw),
    });
  }

  /** The owner's saved chats, most recently used first. */
  @Get('chats')
  listChats(@Query() query: ListChatsDto, @Req() request: AuthRequest): Promise<ChatSummary[]> {
    const ownerId = request.user.id;
    return this.chatsService.list(ownerId, query.limit, query.offset);
  }

  @Get('chats/:id')
  async getChat(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: AuthRequest): Promise<SavedChat> {
    const chat = await this.chatsService.get(request.user.id, id);
    if (!chat) throw new NotFoundException('Chat not found');
    return chat;
  }

  @Delete('chats/:id')
  @HttpCode(204)
  async deleteChat(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: AuthRequest) {
    await this.chatsService.delete(request.user.id, id);
  }
}
