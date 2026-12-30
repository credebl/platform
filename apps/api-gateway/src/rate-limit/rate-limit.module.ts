import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimiterModule } from 'nestjs-rate-limiter';

import { getRateLimitPerSecond } from './rate-limit.config';
import { RateLimiterGuard } from './rate-limiter.guard';

const rateLimitPerSecond = getRateLimitPerSecond();

/** Limits requests per client IP on every API gateway route: APP_GUARD is global wherever it is declared. */
@Module({
  imports: [
    RateLimiterModule.register({
      points: rateLimitPerSecond,
      duration: 1,
      keyPrefix: 'rateLimiter',
      errorMessage: 'Rate limit exceeded, please try again later.'
    })
  ],
  providers: 0 < rateLimitPerSecond ? [{ provide: APP_GUARD, useClass: RateLimiterGuard }] : []
})
export class RateLimitModule {}
