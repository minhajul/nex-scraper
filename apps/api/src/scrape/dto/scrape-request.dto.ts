import { IsUrl } from 'class-validator';
import { IsPublicHttpUrl } from './is-public-url.validator';

export class ScrapeRequestDto {
  /** Absolute http(s) URL of a publicly reachable page to scrape. */
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @IsPublicHttpUrl()
  url!: string;
}
