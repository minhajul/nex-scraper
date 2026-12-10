import { SearchController } from '../search/search.controller';
import { SearchService } from '../search/search.service';
import { AskService } from '../search/ask.service';
import { ChatsService } from '../search/chats.service';
import { UploadsController } from '../uploads/uploads.controller';
import { StorageService } from '../storage/storage.service';
import { AuthService } from "../auth/auth.service";
import { AuthController } from "../auth/auth.controller";
import { SessionGuard } from "../auth/session.guard";
import { Module } from "@nestjs/common";
import { ScrapeController } from "./scrape.controller";
import { JobsService } from "./jobs.service";
import { HealthController } from "../health.controller";
import { CapabilitiesController } from "../capabilities.controller";

@Module({
  controllers: [ScrapeController, HealthController, AuthController, SearchController, CapabilitiesController, UploadsController],
  providers: [JobsService, AuthService, SessionGuard, SearchService, AskService, ChatsService, StorageService],
})
export class ScrapeModule {}
