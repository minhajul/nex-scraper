import { AuthService } from "../auth/auth.service";
import { AuthController } from "../auth/auth.controller";
import { ApiKeyGuard } from "../auth/api-key.guard";
import { Module } from "@nestjs/common";
import { ScrapeController } from "./scrape.controller";
import { JobsService } from "./jobs.service";
import { HealthController } from "../health.controller";

@Module({
  controllers: [ScrapeController, HealthController, AuthController],
  providers: [JobsService, AuthService, ApiKeyGuard],
})
export class ScrapeModule {}
