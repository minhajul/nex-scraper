import { Module } from '@nestjs/common';
import { ScrapeController } from './scrape.controller';
import { JobsService } from './jobs.service';
import { HealthController } from '../health.controller';

@Module({
  controllers: [ScrapeController, HealthController],
  providers: [JobsService],
})
export class ScrapeModule {}
