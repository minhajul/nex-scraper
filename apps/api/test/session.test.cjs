const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { SessionGuard } = require('../dist/auth/session.guard');

const SESSION = 'a'.repeat(64);
const auth = { userForToken: async token => (token === SESSION ? { id: 'alice', email: 'a@ex.com' } : null) };
const context = headers => {
  const request = { headers };
  return { request, switchToHttp: () => ({ getRequest: () => request }) };
};

test('a valid session token signs the request in as its user', async () => {
  const ctx = context({ authorization: `Bearer ${SESSION}` });
  assert.equal(await new SessionGuard(auth).canActivate(ctx), true);
  assert.deepEqual(ctx.request.user, { id: 'alice', email: 'a@ex.com' });
});

test('requests without a session, or with an unknown token or an API key header, are refused', async () => {
  const guard = new SessionGuard(auth);
  for (const headers of [{}, { authorization: 'Bearer nope' }, { authorization: `Basic ${SESSION}` }, { 'x-api-key': SESSION }]) {
    await assert.rejects(guard.canActivate(context(headers)), e => e.getStatus() === 401);
  }
});
