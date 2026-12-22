import { Controller, Get, INestApplication, Module } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import { NestFactory } from '@nestjs/core';

import { configureTrustProxy } from '../trust-proxy.config';

const LIMIT = 50;

// The real limiter with a longer window, so the exact counts do not depend on how fast the machine is.
jest.mock('nestjs-rate-limiter', () => {
  const actual = jest.requireActual('nestjs-rate-limiter');
  const register = (options: object): unknown => actual.RateLimiterModule.register({ ...options, duration: 60 });
  return { ...actual, RateLimiterModule: { register } };
});

describe('RateLimiterGuard behind a proxy', () => {
  jest.setTimeout(30000); // the first import of the Nest modules can be slow on a busy machine

  const originalEnv = process.env;
  let app: INestApplication;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.API_GATEWAY_RATE_LIMIT_PER_SECOND;
    delete process.env.API_GATEWAY_TRUST_PROXY;
  });

  afterEach(async () => {
    await app?.close();
    process.env = originalEnv;
  });

  // The test client connects from 127.0.0.1, so it takes the place of the load balancer.
  const start = async (trustProxy?: string): Promise<(forwardedFor?: string) => Promise<Response>> => {
    if (trustProxy !== undefined) {
      process.env.API_GATEWAY_TRUST_PROXY = trustProxy;
    }
    const { RateLimitModule } = await import('./rate-limit.module');

    @Controller('other')
    class OtherController {
      @Get()
      get(): string {
        return 'ok';
      }
    }

    @Module({ imports: [RateLimitModule], controllers: [OtherController] })
    class TestModule {}

    app = await NestFactory.create(TestModule, { logger: false, abortOnError: false });
    configureTrustProxy(app.getHttpAdapter().getInstance());
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    return (forwardedFor) => {
      const headers = forwardedFor ? { 'x-forwarded-for': forwardedFor } : {};
      return fetch(`http://127.0.0.1:${port}/other`, { headers });
    };
  };

  const exhaust = async (send: () => Promise<Response>): Promise<void> => {
    const responses = await Promise.all(Array.from({ length: LIMIT + 5 }, send));
    expect(responses.filter(({ status }) => 200 === status)).toHaveLength(LIMIT);
    expect(responses.filter(({ status }) => 429 === status)).toHaveLength(5);
  };

  it.each(['1', 'loopback'])('gives each forwarded client its own limit with trust proxy %p', async (trustProxy) => {
    const send = await start(trustProxy);
    await exhaust(() => send('203.0.113.1'));
    expect((await send('203.0.113.2')).status).toBe(200);
  });

  it('does not give a client a new limit when it forges the header behind a trusted proxy', async () => {
    const send = await start('1');
    let count = 0;
    await exhaust(() => send(`198.51.100.${(count += 1)}, 203.0.113.1`));
  });

  it.each([undefined, '10.0.0.0/8', 'true'])('ignores a forged header with trust proxy %p', async (trustProxy) => {
    const send = await start(trustProxy);
    let count = 0;
    await exhaust(() => send(`203.0.113.${(count += 1)}`));
  });

  it('gives each IPv6 network its own limit', async () => {
    const send = await start('1');
    let count = 0;
    await exhaust(() => send(`2001:db8:1:1::${(count += 1)}`));
    expect((await send('2001:db8:1:2::1')).status).toBe(200);
  });

  it.each([
    ['203.0.113.1', '203.0.113.1'],
    ['203.0.113.1:4711', '203.0.113.1'],
    ['::ffff:203.0.113.1', '203.0.113.1'],
    ['::ffff:cb00:7101', '203.0.113.1'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002::9', '2001:db8:1:2::/64'],
    ['2001:db8::', '2001:db8:0:0::/64'],
    ['[2001:db8:1:2::9]:4711', '2001:db8:1:2::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['unknown', 'unknown'],
    [undefined, undefined]
  ])('counts %p under the key %p', async (ip, key) => {
    const { RateLimiterGuard } = await import('./rate-limiter.guard');
    expect(RateLimiterGuard.prototype['getIpFromRequest']({ ip })).toBe(key);
  });
});
