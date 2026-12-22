import { INestApplication, Logger, Module } from '@nestjs/common';
import type { AddressInfo } from 'node:net';

import { DEFAULT_RATE_LIMIT_PER_SECOND, getRateLimitPerSecond } from './rate-limit.config';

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

describe('GeoLocationModule rate limiter', () => {
  const originalEnv = process.env;
  let app: INestApplication;

  beforeEach(() => {
    process.env = { ...originalEnv, NATS_AUTH_TYPE: 'none' };
    jest.spyOn(console, 'log').mockImplementation(() => undefined); // context id lines, one per request
  });

  afterEach(async () => {
    await app?.close();
    jest.restoreAllMocks();
    process.env = originalEnv;
    jest.resetModules();
  });

  // Sends requests to an unknown route of another module: the limiter is global, so it must answer there too.
  const statuses = async (limit: string | undefined, count: number): Promise<number[]> => {
    if (limit === undefined) {
      delete process.env.API_GATEWAY_RATE_LIMIT_PER_SECOND;
    } else {
      process.env.API_GATEWAY_RATE_LIMIT_PER_SECOND = limit;
    }
    jest.resetModules();
    const { GeoLocationModule } = await import('./geo-location.module');
    const { ContextModule } = await import('@credebl/context/contextModule');
    const { Controller, Get } = await import('@nestjs/common');
    const { NestFactory: Factory } = await import('@nestjs/core');

    @Controller('other')
    class OtherController {
      @Get()
      get(): string {
        return 'ok';
      }
    }

    @Module({ imports: [ContextModule, GeoLocationModule], controllers: [OtherController] })
    class TestModule {}

    app = await Factory.create(TestModule, { logger: false, abortOnError: false });
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    const responses = await Promise.all(Array.from({ length: count }, () => fetch(`http://127.0.0.1:${port}/other`)));
    return responses.map(({ status }) => status);
  };

  it('allows only the configured number of requests per second', async () => {
    const result = await statuses('3', 6);
    expect(result.filter((status) => 200 === status)).toHaveLength(3);
    expect(result.filter((status) => 429 === status)).toHaveLength(3);
  });

  it('keeps the limit of 50 when the variable is not set', async () => {
    const result = await statuses(undefined, 55);
    expect(result.filter((status) => 200 === status)).toHaveLength(50);
  });

  it('does not limit requests when set to 0', async () => {
    const result = await statuses('0', 80);
    expect(result.every((status) => 200 === status)).toBe(true);
  });
});
