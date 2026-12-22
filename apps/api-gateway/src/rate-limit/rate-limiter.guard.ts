import { Injectable } from '@nestjs/common';
import { RateLimiterGuard as BaseRateLimiterGuard } from 'nestjs-rate-limiter';
import { isIPv6 } from 'node:net';

/**
 * Returns the /64 network of an IPv6 address. One client usually owns a whole /64, so a limit per address would be
 * easy to bypass. An IPv4 address written as IPv6 in hex (::ffff:102:304) returns the IPv4 address.
 */
function getIpv6Key(ip?: string): string | undefined {
  const address = ip?.replace(/^\[(.*)\](:\d+)?$/, '$1').split('%')[0]; // some proxies send [address]:port
  if (!address || !isIPv6(address)) {
    return undefined;
  }
  const [head, tail] = address.split('::').map((part) => (part ? part.split(':') : []));
  const zeros = tail ? Array.from({ length: 8 - head.length - tail.length }, () => '0') : [];
  const groups = [...head, ...zeros, ...(tail ?? [])].map((group) => Number.parseInt(group, 16));

  if (groups.slice(0, 5).every((group) => 0 === group) && 0xffff === groups[5]) {
    return groups
      .slice(6)
      .flatMap((group) => [group >> 8, group & 0xff])
      .join('.');
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`;
}

/**
 * The library guard reads only IPv4 addresses, so all IPv6 clients shared one limit under the key `undefined`.
 */
@Injectable()
export class RateLimiterGuard extends BaseRateLimiterGuard {
  protected getIpFromRequest(request: { ip: string }): string {
    return super.getIpFromRequest(request) ?? getIpv6Key(request.ip) ?? request.ip;
  }
}
