const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { Controller, Get, Injectable, Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DrainingFastifyAdapter } = require('../dist/draining-adapter');

test('on shutdown, requests in flight finish before the modules (and the database) are closed', async () => {
  const events = [];

  class Database {
    onModuleDestroy() {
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

  const app = await NestFactory.create(AppModule, new DrainingFastifyAdapter(), { logger: false });
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  // A finished request leaves a kept-alive connection open, as the web app's proxy does.
  assert.deepEqual(await (await fetch(`${base}/slow`)).json(), { ok: true });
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
