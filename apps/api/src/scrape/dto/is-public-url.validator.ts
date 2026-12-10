import { lookup } from 'node:dns/promises';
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

const MASK96 = (1n << 96n) - 1n;
const MASK120 = (1n << 120n) - 1n;
const MASK112 = (1n << 112n) - 1n;
const IPV6_RANGES: Array<[bigint, bigint]> = [
  [0n, 0n],
  [1n, 1n],
  [0xffffn << 32n, (0xffffn << 32n) | 0xffffffffn],
  [0x20010db8n << 96n, (0x20010db8n << 96n) | MASK96],
  [0xfc00n << 112n, (0xfdffn << 112n) | MASK112],
  [0xfe80n << 112n, (0xfebfn << 112n) | MASK112],
  [0xffn << 120n, (0xffn << 120n) | MASK120],
];

function isBlockedAddress(address: string): boolean {
  const bare = address.toLowerCase();
  if (isIP(bare) === 4) {
    const numeric = ipv4ToNumber(bare);
    return numeric === null || IPV4_RANGES.some(([min, max]) => numeric >= min && numeric <= max);
  }
  if (isIP(bare) === 6) {
    const numeric = ipv6ToBigInt(bare);
    return numeric === null || IPV6_RANGES.some(([min, max]) => numeric >= min && numeric <= max);
  }
  return true;
}

@ValidatorConstraint({ name: 'isPublicHttpUrl', async: true })
export class IsPublicHttpUrlConstraint implements ValidatorConstraintInterface {
  async validate(url: string): Promise<boolean> {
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

    try {
      const records = await lookup(host, { all: true, verbatim: true });
      return records.length > 0 && records.every((record) => !isBlockedAddress(record.address));
    } catch {
      return false;
    }
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be a publicly reachable http(s) URL (private, reserved and unresolvable hosts are rejected)`;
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
