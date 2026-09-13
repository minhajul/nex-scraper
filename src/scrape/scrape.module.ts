import { Module } from '@nestjs/common';
import { ScrapeController } from './scrape.controller';
import { ScrapeService } from './scrape.service';
import { FirecrawlService } from './firecrawl.service';
import { R2StorageService } from './r2-storage.service';

@Module({
  controllers: [ScrapeController],
  providers: [ScrapeService, FirecrawlService, R2StorageService],
})
export class ScrapeModule {}
