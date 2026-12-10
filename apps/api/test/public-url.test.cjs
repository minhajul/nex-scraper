const assert = require('node:assert/strict');
const { test } = require('node:test');
const { IsPublicHttpUrlConstraint } = require('../dist/scrape/dto/is-public-url.validator');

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
