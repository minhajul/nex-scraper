const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { Controller, Get, Injectable, Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { FastifyAdapter } = require('@nestjs/platform-fastify');

// main.js loads app.module, whose ConfigModule.forRoot checks the environment; nothing connects to it here.
process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none';
const { closeConnectionsOnShutdown } = require('../dist/main');
const { JobsService } = require('../dist/scrape/jobs.service');
const { StorageService } = require('../dist/storage/storage.service');

test('the database and storage are closed by application shutdown hooks, which run after the HTTP server', () => {
  for (const service of [JobsService, StorageService]) {
    assert.equal(typeof service.prototype.onApplicationShutdown, 'function', service.name);
    assert.equal(service.prototype.onModuleDestroy, undefined, service.name);
  }
});

test('on shutdown, requests in flight finish before the database is closed', async () => {
  const events = [];

  class Database {
    onApplicationShutdown() {
      events.push('database closed');
    }
  }
  Injectable()(Database);

  class SlowController {
    async slow() {
      await new Promise((resolve) => setTimeout(resolve, 300));
      events.push('answered');
      return { ok: true };
    }
  }
  Get('slow')(SlowController.prototype, 'slow', Object.getOwnPropertyDescriptor(SlowController.prototype, 'slow'));
  Controller()(SlowController);

  class AppModule {}
  Module({ controllers: [SlowController], providers: [Database] })(AppModule);

  const adapter = new FastifyAdapter();
  closeConnectionsOnShutdown(adapter.getInstance());
  const app = await NestFactory.create(AppModule, adapter, { logger: false });
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  // A finished request leaves a kept-alive connection open, as the web app's proxy does.
  const before = await fetch(`${base}/slow`);
  assert.deepEqual(await before.json(), { ok: true });
  assert.equal(before.headers.get('connection'), 'keep-alive');
  events.length = 0;

  const inFlight = fetch(`${base}/slow`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const started = Date.now();
  await app.close();
  const response = await inFlight;

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('connection'), 'close');
  assert.deepEqual(events, ['answered', 'database closed']);
  // Idle kept-alive connections don't hold the shutdown up until they time out.
  assert.ok(Date.now() - started < 5000, `shutdown took ${Date.now() - started}ms`);
});
