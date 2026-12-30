import { Logger } from '@nestjs/common';

export const DEFAULT_RATE_LIMIT_PER_SECOND = 50;

/**
 * Requests per second that one client IP may send to the API gateway, from API_GATEWAY_RATE_LIMIT_PER_SECOND.
 * 0 turns the limiter off. An unset or invalid value keeps the default, so a typo never removes the protection.
 */
export function getRateLimitPerSecond(value = process.env.API_GATEWAY_RATE_LIMIT_PER_SECOND): number {
  const trimmed = value?.trim();
  if (!trimmed) {
    return DEFAULT_RATE_LIMIT_PER_SECOND;
  }
  const limit = Number(trimmed);
  if (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(limit)) {
    Logger.warn(
      `API_GATEWAY_RATE_LIMIT_PER_SECOND must be a whole number, 0 or more. Using ${DEFAULT_RATE_LIMIT_PER_SECOND}.`,
      'RateLimit'
    );
    return DEFAULT_RATE_LIMIT_PER_SECOND;
  }
  return limit;
}
