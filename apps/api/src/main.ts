import 'reflect-metadata';
import multipart from '@fastify/multipart';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { isSameOrigin, readCookieSecure } from './auth/session-cookie';

async function bootstrap(): Promise<void> {
  // 8 MiB: an Ask chat sends up to 10 earlier answers back (100k characters each, up to 3 bytes per character).
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 8 * 1024 * 1024 }),
  );
  // File uploads (POST /api/uploads); per-file and per-request limits are set where files are read.
  await app.register(multipart);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  // Requests that change something must come from the app's own pages (see isSameOrigin).
  const secure = readCookieSecure(config);
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', async (request, reply) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method) || !request.url.startsWith('/api/')) return;
      if (!isSameOrigin(request.headers, secure)) {
        return reply.code(403).send({ message: 'Invalid request origin', error: 'Forbidden', statusCode: 403 });
      }
    });

  const port = config.getOrThrow<number>('PORT');

  await app.listen(port, '0.0.0.0');
  Logger.log(`nex-scraper API listening on http://0.0.0.0:${port}`, 'Bootstrap');
}

void bootstrap();
