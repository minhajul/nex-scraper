import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {

  // 4 MiB: an Ask chat sends up to 10 earlier answers back (64k characters each, more bytes in non-Latin scripts).
  const app = await NestFactory.create(AppModule, new FastifyAdapter({ bodyLimit: 4 * 1024 * 1024 }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableShutdownHooks();

  const port = app.get(ConfigService).getOrThrow<number>('PORT');

  await app.listen(port, '0.0.0.0');
  Logger.log(`nex-scraper API listening on http://0.0.0.0:${port}`, 'Bootstrap');
}

void bootstrap();
