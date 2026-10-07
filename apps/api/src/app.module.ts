import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateApiEnv } from './config/env';
import { ScrapeModule } from './scrape/scrape.module';
import { WebController } from './web/web.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateApiEnv }),
    ScrapeModule,
  ],
  controllers: [WebController],
})
export class AppModule {}
