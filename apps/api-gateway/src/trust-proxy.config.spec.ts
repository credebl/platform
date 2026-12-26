import * as express from 'express';
import type { Application, Request } from 'express';
import { Logger } from '@nestjs/common';

import { configureTrustProxy, getSignInIp } from './trust-proxy.config';

const LOAD_BALANCER = '10.0.0.5';

const configuredApp = (value?: string): Application => {
  const app = express();
  configureTrustProxy(app, value);
  return app;
};

const requestTo = (app: Application, forwardedFor?: string, remoteAddress = LOAD_BALANCER): Request => {
  const { request } = app as unknown as { request: Request };
  const headers = forwardedFor ? { 'x-forwarded-for': forwardedFor } : {};
  return Object.assign(Object.create(request), { headers, socket: { remoteAddress } });
};

describe('configureTrustProxy', () => {
  beforeEach(() => jest.spyOn(Logger, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it.each([undefined, '', '  ', '0'])('trusts no proxy for %p', (value) => {
    expect(requestTo(configuredApp(value), '203.0.113.1').ip).toBe(LOAD_BALANCER);
    expect(Logger.warn).not.toHaveBeenCalled();
  });

  it.each(['1', ' 1 ', '10.0.0.5', '10.0.0.0/8', '192.168.1.1, 10.0.0.0/8', 'loopback,uniquelocal', '::1,10.0.0.0/8'])(
    'returns the client address for %p and ignores what the client wrote in the header',
    (value) => {
      // The load balancer appends the address it saw, so the left entry is the forged one.
      expect(requestTo(configuredApp(value), '198.51.100.9, 203.0.113.1').ip).toBe('203.0.113.1');
      expect(Logger.warn).not.toHaveBeenCalled();
    }
  );

  it('ignores the header from an address outside the trusted subnets', () => {
    expect(requestTo(configuredApp('10.0.0.0/8'), '203.0.113.1', '198.51.100.9').ip).toBe('198.51.100.9');
  });

  it.each(['true', 'TRUE', '*', '-1', '1.5', '11', '1,10.0.0.0/8', '10.0.0.0/8,', '10.0.0.0/33', '0.0.0.0/0', '::/0'])(
    'warns and trusts no proxy for %p',
    (value) => {
      expect(requestTo(configuredApp(value), '203.0.113.1').ip).toBe(LOAD_BALANCER);
      expect(Logger.warn).toHaveBeenCalledTimes(1);
    }
  );
});

describe('getSignInIp', () => {
  it('keeps the first forwarded address when no proxy is configured', () => {
    expect(getSignInIp(requestTo(configuredApp(), '198.51.100.9, 203.0.113.1'))).toBe('198.51.100.9');
    expect(getSignInIp(requestTo(configuredApp()))).toBe(LOAD_BALANCER);
  });

  it('uses the verified address when a proxy is configured', () => {
    expect(getSignInIp(requestTo(configuredApp('1'), '198.51.100.9, 203.0.113.1'))).toBe('203.0.113.1');
  });
});
