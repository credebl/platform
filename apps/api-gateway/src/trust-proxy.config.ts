import { Logger } from '@nestjs/common';
import type { Application, Request } from 'express';
import { isIP } from 'node:net';

const NAMED_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

// A hop count longer than the real proxy chain lets a client choose its own address, so a very large one is as unsafe as `true`.
const MAX_HOPS = 10;

function parseTrustProxy(value: string): number | string[] {
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops > MAX_HOPS) {
      throw new Error(`Hop count too high: ${value}`);
    }
    return hops;
  }
  const entries = value.split(',').map((entry) => entry.trim());
  // Express reads a bare number in a list as an IPv4 address, so check the address part here. It checks the prefix length.
  const invalid = entries.find((entry) => !NAMED_RANGES.has(entry) && !isIP(entry.split('/')[0]));
  if (invalid !== undefined) {
    throw new Error(`Invalid entry: '${invalid}'`);
  }
  return entries;
}

/**
 * Sets Express `trust proxy` from API_GATEWAY_TRUST_PROXY, so that `request.ip` is the client and not the load balancer.
 * Accepts a hop count, or a comma-separated list of proxy addresses, subnets and Express range names.
 * An unset or invalid value trusts no proxy. `true` is invalid: any client could then forge X-Forwarded-For.
 */
export function configureTrustProxy(expressApp: Application, value = process.env.API_GATEWAY_TRUST_PROXY): void {
  const trimmed = value?.trim();
  if (!trimmed) {
    return;
  }
  try {
    expressApp.set('trust proxy', parseTrustProxy(trimmed));
  } catch (error) {
    expressApp.set('trust proxy', false); // Express stores the value before it validates it
    Logger.warn(
      `API_GATEWAY_TRUST_PROXY must be a hop count from 0 to ${MAX_HOPS}, or a comma-separated list of proxy addresses or subnets. No proxy is trusted. ${error.message}`,
      'TrustProxy'
    );
  }
}

/**
 * Client address to record for a sign-in. It is for display only: without API_GATEWAY_TRUST_PROXY it comes from
 * X-Forwarded-For unchecked, so a client can forge it.
 */
export function getSignInIp(request: Request): string | undefined {
  if (request.app.get('trust proxy')) {
    return request.ip;
  }
  return (request.headers['x-forwarded-for'] as string)?.split(',')[0] || request.socket.remoteAddress;
}
