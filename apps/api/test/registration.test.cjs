const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { AuthController } = require('../dist/auth/auth.controller');
const { validateApiEnv } = require('../dist/config/env');

const DATABASE_URL = 'postgresql://user:pass@localhost:5432/nex_scraper';
const config = (values) => ({
  getOrThrow: (key) => {
    if (!(key in values)) throw new Error(`missing ${key}`);
    return values[key];
  },
});

test('registration is open unless ALLOW_REGISTRATION is "false"', () => {
  assert.equal(validateApiEnv({ DATABASE_URL }).ALLOW_REGISTRATION, true);
  assert.equal(validateApiEnv({ DATABASE_URL, ALLOW_REGISTRATION: '' }).ALLOW_REGISTRATION, true);
  assert.equal(validateApiEnv({ DATABASE_URL, ALLOW_REGISTRATION: 'true' }).ALLOW_REGISTRATION, true);
  assert.equal(validateApiEnv({ DATABASE_URL, ALLOW_REGISTRATION: 'false' }).ALLOW_REGISTRATION, false);
  assert.equal(validateApiEnv({ DATABASE_URL, ALLOW_REGISTRATION: ' "FALSE" ' }).ALLOW_REGISTRATION, false);
});

test('a mistyped ALLOW_REGISTRATION stops the boot rather than leaving registration open', () => {
  assert.throws(
    () => validateApiEnv({ DATABASE_URL, ALLOW_REGISTRATION: 'no' }),
    /ALLOW_REGISTRATION must be "true" or "false", got "no"/,
  );
});

test('closed registration refuses new accounts with 403 before touching the database', async () => {
  let registered = false;
  const auth = {
    limitFailures: async (_email, run) => run(),
    register: async () => {
      registered = true;
    },
  };
  const controller = new AuthController(auth, config({ ALLOW_REGISTRATION: false, COOKIE_SECURE: false }));
  await assert.rejects(
    controller.register({ email: 'a@ex.com', password: 'long enough password' }, { header: () => {} }),
    (error) => error.getStatus() === 403 && error.message === 'Registration is closed.',
  );
  assert.equal(registered, false);
});

test('open registration signs the new account in', async () => {
  const user = { id: 'alice', email: 'a@ex.com' };
  const auth = {
    limitFailures: async (_email, run) => run(),
    register: async () => ({ token: 't', expiresIn: 60, user }),
  };
  const headers = {};
  const reply = { header: (name, value) => Object.assign(headers, { [name]: value }) };
  const controller = new AuthController(auth, config({ ALLOW_REGISTRATION: true, COOKIE_SECURE: false }));
  assert.deepEqual(await controller.register({ email: 'a@ex.com', password: 'long enough password' }, reply), {
    user,
  });
  assert.match(headers['set-cookie'], /^nex_session=t;/);
});

test('the public registration endpoint says whether registration is open', () => {
  assert.deepEqual(new AuthController({}, config({ ALLOW_REGISTRATION: true })).registration(), { open: true });
  assert.deepEqual(new AuthController({}, config({ ALLOW_REGISTRATION: false })).registration(), { open: false });
});
