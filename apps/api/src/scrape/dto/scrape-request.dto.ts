import { IsIn, IsOptional, IsUrl } from 'class-validator';
import { IsPublicHttpUrl } from './is-public-url.validator';

export class ScrapeRequestDto {

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @IsPublicHttpUrl()
  url!: string;

  @IsOptional()
  @IsIn(['scrape', 'crawl'])
  mode?: 'scrape' | 'crawl';
}
