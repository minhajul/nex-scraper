import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];
const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal', 'metadata.goog']);

function ipv4ToNumber(address: string): number | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function ipv6ToBigInt(address: string): bigint | null {
  let addr = address.split('%')[0];

  const v4 = addr.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) {
    const numeric = ipv4ToNumber(v4[2]);
    if (numeric === null) return null;
    addr = `${v4[1]}${(numeric >>> 16).toString(16)}:${(numeric & 0xffff).toString(16)}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] === '' ? [] : halves[0].split(':');
  const tail = halves.length === 2 ? (halves[1] === '' ? [] : halves[1].split(':')) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 && fill !== 0) return null;
  if (fill < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...tail];

  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

const IPV4_RANGES: Array<[number, number]> = [
  [0, 0x00ffffff],
  [0x0a000000, 0x0affffff],
  [0x64400000, 0x647fffff],
  [0x7f000000, 0x7fffffff],
  [0xa9fe0000, 0xa9feffff],
  [0xac100000, 0xac1fffff],
  [0xc0000000, 0xc00000ff],
  [0xc0000200, 0xc00002ff],
  [0xc0a80000, 0xc0a8ffff],
  [0xc6120000, 0xc613ffff],
  [0xc6336400, 0xc63364ff],
  [0xcb007100, 0xcb0071ff],
  [0xe0000000, 0xefffffff],
  [0xf0000000, 0xffffffff],
];

const MASK32 = 0xffffffffn;
const MASK96 = (1n << 96n) - 1n;
const MASK120 = (1n << 120n) - 1n;
const MASK112 = (1n << 112n) - 1n;
const IPV6_RANGES: Array<[bigint, bigint]> = [
  // ::/96: the unspecified address, loopback and deprecated IPv4-compatible addresses (::a.b.c.d).
  [0n, MASK32],
  // 64:ff9b:1::/48: NAT64 local use (RFC 8215); never a public destination.
  [0x0064ff9b0001n << 80n, (0x0064ff9b0001n << 80n) | ((1n << 80n) - 1n)],
  [0x20010db8n << 96n, (0x20010db8n << 96n) | MASK96],
  [0xfc00n << 112n, (0xfdffn << 112n) | MASK112],
  // fe80::/10 link-local and the deprecated fec0::/10 site-local.
  [0xfe80n << 112n, (0xfeffn << 112n) | MASK112],
  [0xffn << 120n, (0xffn << 120n) | MASK120],
];

/**
 * The IPv4 address that an IPv6 address reaches, for the forms that embed one:
 * IPv4-mapped ::ffff:a.b.c.d, NAT64 64:ff9b::a.b.c.d, 6to4 2002:AABB:CCDD::/48 and
 * Teredo 2001:0::/32 (the client address is the last 32 bits, inverted).
 */
function embeddedIpv4(value: bigint): number | null {
  if (value >> 32n === 0xffffn) return Number(value & MASK32);
  if (value >> 32n === 0x0064ff9b0000000000000000n) return Number(value & MASK32);
  if (value >> 112n === 0x2002n) return Number((value >> 80n) & MASK32);
  if (value >> 96n === 0x20010000n) return Number((value & MASK32) ^ MASK32);
  return null;
}

const isBlockedIpv4 = (numeric: number) => IPV4_RANGES.some(([min, max]) => numeric >= min && numeric <= max);

function isBlockedAddress(address: string): boolean {
  const bare = address.toLowerCase();
  if (isIP(bare) === 4) {
    const numeric = ipv4ToNumber(bare);
    return numeric === null || isBlockedIpv4(numeric);
  }
  if (isIP(bare) === 6) {
    const numeric = ipv6ToBigInt(bare);
    if (numeric === null || IPV6_RANGES.some(([min, max]) => numeric >= min && numeric <= max)) return true;
    const ipv4 = embeddedIpv4(numeric);
    return ipv4 !== null && isBlockedIpv4(ipv4);
  }
  return true;
}

/** How long to wait for a DNS answer before treating the host as unresolvable. */
export const DNS_TIMEOUT_MS = 3_000;

/**
 * Queries go through c-ares, not dns.lookup: getaddrinfo runs on libuv's small thread
 * pool, which scrypt shares, and racing it against a timer only stops the wait while the
 * lookup keeps holding a pool thread. c-ares runs off the pool and gives up on its own.
 * It skips /etc/hosts, which is fine: the API pod's hosts file isn't the worker's.
 */
const dnsResolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });

type AddressResolver = Pick<Resolver, 'resolve4' | 'resolve6'>;

/** Every IPv4 and IPv6 address a host name resolves to; empty if it has none or DNS fails. */
async function resolveAddresses(host: string, resolver: AddressResolver): Promise<string[]> {
  const results = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
  return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
}

/**
 * Whether a URL is http(s) and its host, and every address the host resolves to, is
 * public: not private, loopback, link-local, reserved, or an internal host name.
 * Used for new scrapes (ScrapeRequestDto) and again when one is retried. `resolver` is
 * there for tests.
 */
export async function isPublicHttpUrl(url: string, resolver: AddressResolver = dnsResolver): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return false;
  }
  if (isIP(host) !== 0) {
    return !isBlockedAddress(host);
  }

  const addresses = await resolveAddresses(host, resolver);
  return addresses.length > 0 && addresses.every((address) => !isBlockedAddress(address));
}

/** The 400 message for a URL that isPublicHttpUrl rejects. */
export const publicUrlMessage = (property: string) =>
  `${property} must be a publicly reachable http(s) URL (private, reserved and unresolvable hosts are rejected)`;

@ValidatorConstraint({ name: 'isPublicHttpUrl', async: true })
export class IsPublicHttpUrlConstraint implements ValidatorConstraintInterface {
  validate(url: string): Promise<boolean> {
    return isPublicHttpUrl(url);
  }

  defaultMessage(args: ValidationArguments): string {
    return publicUrlMessage(args.property);
  }
}

export function IsPublicHttpUrl(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsPublicHttpUrlConstraint,
    });
  };
}
