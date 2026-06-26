import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'rateLimit';

export interface RateLimitOptions {
  /** Bucket name; requests sharing a bucket share the counter. */
  name: string;
  /** Max requests per minute, per user. */
  limit: number;
}

/** Overrides the default per-user rate limit for a route. */
export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_KEY, options);
