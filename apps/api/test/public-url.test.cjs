const assert = require('node:assert/strict');
const { test } = require('node:test');
const dgram = require('node:dgram');
const { Resolver } = require('node:dns/promises');
const {
  DNS_TIMEOUT_MS,
  IsPublicHttpUrlConstraint,
  isPublicHttpUrl,
} = require('../dist/scrape/dto/is-public-url.validator');
const { ScrapeController } = require('../dist/scrape/scrape.controller');

const validator = new IsPublicHttpUrlConstraint();

test('rejects private and reserved IPv4 ranges, including their boundaries', async () => {
  const blocked = [
    '0.0.0.0',
    '0.1.2.3',
    '0.255.255.255',
    '10.0.0.0',
    '10.0.255.255',
    '10.1.2.3',
    '10.255.255.255',
    '100.64.0.0',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.255',
    '169.254.0.0',
    '169.254.255.255',
    '172.16.0.0',
    '172.31.255.255',
    '192.0.0.0',
    '192.0.0.255',
    '192.0.2.1',
    '192.168.0.0',
    '192.168.255.255',
    '198.18.0.0',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.0',
    '239.255.255.255',
    '240.0.0.0',
    '255.255.255.255',
  ];
  for (const ip of blocked) assert.equal(await validator.validate(`http://${ip}/`), false, ip);
});

test('accepts public IPv4 addresses adjacent to blocked ranges', async () => {
  for (const ip of [
    '1.0.0.1',
    '9.255.255.255',
    '11.0.0.0',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '8.8.8.8',
  ]) {
    assert.equal(await validator.validate(`https://${ip}/`), true, ip);
  }
});

test('handles IPv6 literals directly and rejects non-public ranges', async () => {
  for (const ip of [
    '::',
    '::1',
    '::ffff:10.1.2.3',
    'fc00::1',
    'fdff:ffff::1',
    'fe80::1',
    'febf:ffff::1',
    'ff02::1',
    '2001:db8::1',
  ]) {
    assert.equal(await validator.validate(`http://[${ip}]/`), false, ip);
  }
  assert.equal(await validator.validate('https://[2606:4700:4700::1111]/'), true);
});

test('rejects internal hosts, unsupported protocols, and malformed input', async () => {
  for (const url of [
    'http://localhost/',
    'http://localhost./',
    'http://service.local/',
    'http://service.internal/',
    'http://router.home.arpa/',
    'ftp://8.8.8.8/',
    'not-a-url',
  ]) {
    assert.equal(await validator.validate(url), false, url);
  }
});

test('rejects IPv6 forms that embed a private IPv4 address', async () => {
  for (const ip of [
    // IPv4-mapped and IPv4-compatible (::/96 is refused whole).
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '::127.0.0.1',
    '::8.8.8.8',
    '::2',
    // NAT64: the well-known prefix carries the address; local-use 64:ff9b:1::/48 is refused whole.
    '64:ff9b::a9fe:a9fe',
    '64:ff9b::10.0.0.1',
    '64:ff9b:1::8.8.8.8',
    // 6to4 carries it in bits 16-47.
    '2002:a9fe:a9fe::1',
    '2002:7f00:1::',
    // Teredo: the client address is the last 32 bits, inverted (~127.0.0.1 = 80ff:fffe).
    '2001:0:4136:e378:8000:63bf:80ff:fffe',
    '2001::5601:5601',
    // Site-local fec0::/10.
    'fec0::1',
  ]) {
    assert.equal(await isPublicHttpUrl(`http://[${ip}]/`), false, ip);
  }
});

test('accepts public IPv6 addresses, including ones that embed a public IPv4 address', async () => {
  for (const ip of [
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
    '64:ff9b::8.8.8.8',
    '2002:808:808::1',
    // Teredo client 8.8.8.8: f7f7:f7f7 inverted.
    '2001:0:4136:e378:8000:63bf:f7f7:f7f7',
  ]) {
    assert.equal(await isPublicHttpUrl(`https://[${ip}]/`), true, ip);
  }
});

const notFound = (host) => Object.assign(new Error(`queryA ENOTFOUND ${host}`), { code: 'ENOTFOUND' });

test('host names are checked by every address they resolve to', async (t) => {
  const resolve4 = t.mock.method(Resolver.prototype, 'resolve4', async (host) =>
    host === 'mixed.example' ? ['8.8.8.8'] : ['1.1.1.1'],
  );
  const resolve6 = t.mock.method(Resolver.prototype, 'resolve6', async (host) =>
    host === 'mixed.example' ? ['64:ff9b::7f00:1'] : ['2606:4700:4700::1111'],
  );
  assert.equal(await isPublicHttpUrl('https://mixed.example/'), false);
  assert.equal(await isPublicHttpUrl('https://public.example/'), true);
  assert.equal(resolve4.mock.callCount(), 2);
  assert.equal(resolve6.mock.callCount(), 2);
});

test('a host with addresses in only one family is checked by those', async (t) => {
  t.mock.method(Resolver.prototype, 'resolve4', async (host) => {
    if (host === 'v4.example') return ['10.0.0.1'];
    throw Object.assign(new Error(`queryA ENODATA ${host}`), { code: 'ENODATA' });
  });
  t.mock.method(Resolver.prototype, 'resolve6', async (host) => {
    if (host === 'v6.example') return ['2606:4700:4700::1111'];
    throw Object.assign(new Error(`queryAaaa ENODATA ${host}`), { code: 'ENODATA' });
  });
  assert.equal(await isPublicHttpUrl('https://v4.example/'), false);
  assert.equal(await isPublicHttpUrl('https://v6.example/'), true);
});

test('a host that does not resolve is rejected', async (t) => {
  t.mock.method(Resolver.prototype, 'resolve4', async (host) => {
    throw notFound(host);
  });
  t.mock.method(Resolver.prototype, 'resolve6', async (host) => {
    throw notFound(host);
  });
  assert.equal(await isPublicHttpUrl('https://missing.example/'), false);
});

test('IP literals are checked without DNS', async (t) => {
  const resolve4 = t.mock.method(Resolver.prototype, 'resolve4', async () => ['8.8.8.8']);
  const resolve6 = t.mock.method(Resolver.prototype, 'resolve6', async () => ['2606:4700:4700::1111']);
  assert.equal(await isPublicHttpUrl('https://8.8.8.8/'), true);
  assert.equal(await isPublicHttpUrl('https://[::1]/'), false);
  assert.equal(resolve4.mock.callCount() + resolve6.mock.callCount(), 0);
});

test('a DNS server that never answers is given up after the timeout, rejecting the URL', async (t) => {
  // A local server that takes queries and never replies, and a resolver with a short timeout.
  const server = dgram.createSocket('udp4');
  let queries = 0;
  server.on('message', () => queries++);
  await new Promise((resolve) => server.bind(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const resolver = new Resolver({ timeout: 100, tries: 1 });
  resolver.setServers([`127.0.0.1:${server.address().port}`]);

  const started = Date.now();
  assert.equal(await isPublicHttpUrl('https://slow.example/', resolver), false);
  assert.ok(Date.now() - started < 2_000, 'gave up well before a test timeout');
  assert.ok(queries >= 2, 'both families were queried');
  assert.equal(DNS_TIMEOUT_MS, 3000);
});

test('a retry checks the URL again and refuses one that is no longer public', async () => {
  const enqueued = [];
  const jobs = {
    getJob: async (id) => ({
      id,
      status: 'failed',
      kind: 'scrape',
      url: id === 'old' ? 'http://[::127.0.0.1]/' : 'https://8.8.8.8/',
    }),
    assertCanQueue: async () => {},
    enqueueScrape: async (url, kind, owner) => {
      enqueued.push(url);
      return { id: 'new', status: 'queued', url, kind, ownerId: owner, createdAt: new Date() };
    },
  };
  const controller = new ScrapeController(jobs, {});
  await assert.rejects(controller.retry('old', { user: { id: 'alice' } }), (error) => {
    assert.equal(error.getStatus(), 400);
    assert.deepEqual(error.getResponse().message, [
      'url must be a publicly reachable http(s) URL (private, reserved and unresolvable hosts are rejected)',
    ]);
    return true;
  });
  await controller.retry('ok', { user: { id: 'alice' } });
  assert.deepEqual(enqueued, ['https://8.8.8.8/']);
});
