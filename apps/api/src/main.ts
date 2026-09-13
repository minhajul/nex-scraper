import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  // Fastify instead of Express: drops the multer dependency chain
  // (4 unfixed high advisories) — this API never accepts file uploads.
  const app = await NestFactory.create(AppModule, new FastifyAdapter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  // Graceful shutdown on SIGTERM so Kubernetes rolls pods cleanly.
  app.enableShutdownHooks();

  // PORT is validated (fail-fast) by validateApiEnv during module init.
  const port = app.get(ConfigService).getOrThrow<number>('PORT');
  // Bind all interfaces — required inside containers.
  await app.listen(port, '0.0.0.0');
  Logger.log(`nex-scraper API listening on http://0.0.0.0:${port}`, 'Bootstrap');
}

void bootstrap();
