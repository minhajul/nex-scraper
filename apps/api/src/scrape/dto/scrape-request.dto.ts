import { IsUrl } from 'class-validator';

export class ScrapeRequestDto {
  /** Absolute http(s) URL of the page to scrape. */
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  url!: string;
}
