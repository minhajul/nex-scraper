const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JobsRepository } = require('../dist/jobs/repository');

test('saved pages have NUL characters removed, which Postgres text cannot store', async () => {
  let params;
  const repository = new JobsRepository({ query: async (sql, values) => { params = values; return { rows: [] }; } });
  await repository.savePages('job', 'owner', [{ url: 'https://ex.com/\u0000', title: 'T\u0000itle', markdown: 'a\u0000b' }]);
  assert.deepEqual(params, ['job', 'owner', ['https://ex.com/'], ['Title'], ['ab']]);
});
