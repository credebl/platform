import { INestApplication, Logger, Module } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { DEFAULT_RATE_LIMIT_PER_SECOND, getRateLimitPerSecond } from './rate-limit.config';

// The real limiter with a longer window, so the exact counts do not depend on how fast the machine is.
jest.mock('nestjs-rate-limiter', () => {
  const actual = jest.requireActual('nestjs-rate-limiter');
  const register = (options: object): unknown => actual.RateLimiterModule.register({ ...options, duration: 60 });
  return { ...actual, RateLimiterModule: { register } };
});

describe('getRateLimitPerSecond', () => {
  beforeEach(() => jest.spyOn(Logger, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['200', 200],
    [' 75 ', 75],
    ['0', 0]
  ])('uses the configured value %p', (value, expected) => {
    expect(getRateLimitPerSecond(value)).toBe(expected);
    expect(Logger.warn).not.toHaveBeenCalled();
  });

  it.each(['', '   '])('keeps the default for the empty value %p', (value) => {
    expect(getRateLimitPerSecond(value)).toBe(DEFAULT_RATE_LIMIT_PER_SECOND);
    expect(Logger.warn).not.toHaveBeenCalled();
  });

  it.each(['-1', '1.5', 'abc', '1e3', '99999999999999999999'])('warns and keeps the default for %p', (value) => {
    expect(getRateLimitPerSecond(value)).toBe(DEFAULT_RATE_LIMIT_PER_SECOND);
    expect(Logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe('RateLimitModule', () => {
  jest.setTimeout(30000); // the first import of the Nest modules can be slow on a busy machine

  const originalEnv = process.env;
  let app: INestApplication;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(async () => {
    await app?.close();
    process.env = originalEnv;
    jest.resetModules();
  });

  // The route belongs to another module: the limiter is global, so it must answer there too.
  const send = async (limit: string | undefined, count: number): Promise<Response[]> => {
    if (limit === undefined) {
      delete process.env.API_GATEWAY_RATE_LIMIT_PER_SECOND;
    } else {
      process.env.API_GATEWAY_RATE_LIMIT_PER_SECOND = limit;
    }
    jest.resetModules();
    const { RateLimitModule } = await import('./rate-limit.module');
    const { Controller, Get } = await import('@nestjs/common');
    const { NestFactory: Factory } = await import('@nestjs/core');

    @Controller('other')
    class OtherController {
      @Get()
      get(): string {
        return 'ok';
      }
    }

    @Module({ imports: [RateLimitModule], controllers: [OtherController] })
    class TestModule {}

    app = await Factory.create(TestModule, { logger: false, abortOnError: false });
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    return Promise.all(Array.from({ length: count }, () => fetch(`http://127.0.0.1:${port}/other`)));
  };

  it('allows only the configured number of requests per second', async () => {
    const statuses = (await send('3', 6)).map(({ status }) => status);
    expect(statuses.filter((status) => 200 === status)).toHaveLength(3);
    expect(statuses.filter((status) => 429 === status)).toHaveLength(3);
  });

  it('keeps the limit of 50 when the variable is not set', async () => {
    const [response] = await send(undefined, 1);
    expect(response.headers.get('X-RateLimit-Limit')).toBe('50');
  });

  it('does not limit requests when set to 0', async () => {
    const [response] = await send('0', 1);
    expect(response.status).toBe(200);
    expect(response.headers.has('X-RateLimit-Limit')).toBe(false);
  });

  it('is imported by the gateway AppModule', () => {
    const source = readFileSync(join(__dirname, '../app.module.ts'), 'utf8');
    expect(source).toMatch(/imports: \[[^\]]*\bRateLimitModule\b/);
  });
});
