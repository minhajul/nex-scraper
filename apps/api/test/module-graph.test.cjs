const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { NestFactory } = require('@nestjs/core');

// ConfigModule.forRoot validates the environment when app.module loads; nothing connects to it here.
process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none';
const { AppModule } = require('../dist/app.module');
const { JobsService } = require('../dist/scrape/jobs.service');

/** Every controller and provider class in a module and the modules it imports. */
function classesOf(module, seen = new Set()) {
  if (typeof module !== 'function' || seen.has(module)) return [];
  seen.add(module);
  const own = [
    ...(Reflect.getMetadata('controllers', module) ?? []),
    ...(Reflect.getMetadata('providers', module) ?? []),
  ];
  const imported = (Reflect.getMetadata('imports', module) ?? []).flatMap((child) => classesOf(child, seen));
  return [...own.filter((entry) => typeof entry === 'function'), ...imported];
}

test('every class is compiled with its constructor parameter types, which Nest injects by', () => {
  const classes = classesOf(AppModule);
  assert.ok(classes.length > 5);
  for (const cls of classes) {
    assert.equal(Reflect.getMetadata('design:paramtypes', cls)?.length ?? 0, cls.length, cls.name);
  }
});

test('the API module graph resolves every dependency (no database needed)', async (t) => {
  // Only JobsService connects at startup; skip that, everything else is built as in production.
  t.mock.method(JobsService.prototype, 'onModuleInit', async () => {});
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  try {
    for (const cls of classesOf(AppModule)) assert.ok(app.get(cls, { strict: false }) instanceof cls, cls.name);
    assert.ok(app.get(JobsService, { strict: false }).config, 'JobsService got its ConfigService');
  } finally {
    await app.close();
  }
});
