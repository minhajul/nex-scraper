import { Body, Controller, HttpCode, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiKeyGuard, AuthRequest } from '../auth/api-key.guard';
import { SearchService } from './search.service';

export class SearchDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  query!: string;
}

@Controller('api/search')
@UseGuards(ApiKeyGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Post()
  @HttpCode(200)
  search(@Body() body: SearchDto, @Req() request: AuthRequest) {
    if (!request.user) throw new UnauthorizedException('Sign in to search your documents.');
    return this.searchService.search(body.query, request.user.id);
  }
}
