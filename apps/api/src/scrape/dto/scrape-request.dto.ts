import { IsUrl } from 'class-validator';
import { IsPublicHttpUrl } from './is-public-url.validator';

export class ScrapeRequestDto {

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @IsPublicHttpUrl()
  url!: string;
}
