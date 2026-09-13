import { Body, Controller, Post } from '@nestjs/common';
import { ScrapeRequestDto } from './dto/scrape-request.dto';
import { ScrapeResult, ScrapeService } from './scrape.service';

@Controller('api')
export class ScrapeController {
  constructor(private readonly scrapeService: ScrapeService) {}

  /**
   * POST /api/scrape  { "url": "https://example.com/article" }
   *
   * Scrapes the page with Firecrawl and stores the raw markdown (.md) in the
   * configured R2 bucket. Returns the object key so callers can reference it.
   */
  @Post('scrape')
  async scrape(@Body() dto: ScrapeRequestDto): Promise<ScrapeResult> {
    return this.scrapeService.scrapeAndStore(dto.url);
  }
}
