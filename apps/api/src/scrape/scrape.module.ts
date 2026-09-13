import { Module } from '@nestjs/common';
import { ScrapeController } from './scrape.controller';
import { JobsService } from './jobs.service';

@Module({
  controllers: [ScrapeController],
  providers: [JobsService],
})
export class ScrapeModule {}
