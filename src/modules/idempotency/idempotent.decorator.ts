import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_KEY = 'idempotent';

/**
 * Marks a mutating POST handler as idempotency-aware. The
 * IdempotencyInterceptor replays the stored response when the same
 * `Idempotency-Key` is reused within the TTL.
 */
export const Idempotent = () => SetMetadata(IDEMPOTENT_KEY, true);
