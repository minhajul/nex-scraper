import { Module } from '@nestjs/common';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { SessionGuard } from '../auth/session.guard';
import { CapabilitiesController } from '../capabilities.controller';
import { HealthController } from '../health.controller';
import { AskService } from '../search/ask.service';
import { ChatsService } from '../search/chats.service';
import { SearchController } from '../search/search.controller';
import { SearchService } from '../search/search.service';
import { StorageService } from '../storage/storage.service';
import { UploadsController } from '../uploads/uploads.controller';
import { JobsService } from './jobs.service';
import { ScrapeController } from './scrape.controller';

@Module({
  controllers: [
    ScrapeController,
    HealthController,
    AuthController,
    SearchController,
    CapabilitiesController,
    UploadsController,
  ],
  providers: [JobsService, AuthService, SessionGuard, SearchService, AskService, ChatsService, StorageService],
})
export class ScrapeModule {}
