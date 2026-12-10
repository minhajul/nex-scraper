const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { SessionGuard } = require('../dist/auth/session.guard');
const { isSameOrigin, sessionCookie, sessionToken } = require('../dist/auth/session-cookie');

const SESSION = 'a'.repeat(64);
const auth = { userForToken: async (token) => (token === SESSION ? { id: 'alice', email: 'a@ex.com' } : null) };
const context = (headers) => {
  const request = { headers };
  return { request, switchToHttp: () => ({ getRequest: () => request }) };
};

test('the session cookie signs the request in as its user', async () => {
  const ctx = context({ cookie: `theme=dark; nex_session=${SESSION}` });
  assert.equal(await new SessionGuard(auth).canActivate(ctx), true);
  assert.deepEqual(ctx.request.user, { id: 'alice', email: 'a@ex.com' });
});

test('requests without the cookie, with an unknown token, or with a bearer token are refused', async () => {
  const guard = new SessionGuard(auth);
  for (const headers of [
    {},
    { cookie: 'nex_session=nope' },
    { cookie: 'other=1' },
    { authorization: `Bearer ${SESSION}` },
    // Not valid percent-encoding: an unknown token, not a 500.
    { cookie: 'nex_session=%E0%A4%A' },
  ]) {
    await assert.rejects(guard.canActivate(context(headers)), (e) => e.getStatus() === 401);
  }
});

test('the session cookie is HttpOnly and SameSite=Lax, Secure only for HTTPS, and can be cleared', () => {
  assert.equal(sessionCookie('t', 60, false), 'nex_session=t; Path=/; Max-Age=60; HttpOnly; SameSite=Lax');
  assert.equal(sessionCookie('t', 60, true), 'nex_session=t; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure');
  assert.equal(sessionCookie('', 0, false), 'nex_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  assert.equal(sessionToken('a=1; nex_session=abc'), 'abc');
  assert.equal(sessionToken('nex_session='), undefined);
  assert.equal(sessionToken('nex_session=%E0%A4%A'), '%E0%A4%A');
  assert.equal(sessionToken(undefined), undefined);
});

test('only the host the browser used counts as the same origin', () => {
  // Through the Next.js rewrite, Host is the API and X-Forwarded-Host is what the browser used.
  const proxied = { host: 'nestjs-api:3000', 'x-forwarded-host': 'localhost:3000' };
  assert.equal(isSameOrigin({ ...proxied, origin: 'http://localhost:3000' }, false), true);
  assert.equal(isSameOrigin({ ...proxied, origin: 'http://localhost:8080' }, false), false);
  assert.equal(isSameOrigin({ ...proxied, origin: 'https://localhost:3000' }, false), false);
  assert.equal(isSameOrigin({ ...proxied, origin: 'http://localhost:3000' }, true), false);
  assert.equal(isSameOrigin({ host: 'app.example', origin: 'https://app.example' }, true), true);
  assert.equal(isSameOrigin({ ...proxied }, false), false);
  assert.equal(isSameOrigin({ ...proxied, origin: 'null' }, false), false);
});
