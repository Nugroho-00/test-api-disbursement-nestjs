import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { REDIS_CLIENT } from '../redis/redis.module';
import { AuthenticatedUser } from '../../modules/auth/interfaces/authenticated-user.interface';
import { IS_PUBLIC_KEY } from '../../modules/auth/decorators/public.decorator';
import { RATE_LIMIT_KEY, RateLimitOptions } from './rate-limit.decorator';

const WINDOW_MS = 60_000;

// Atomic fixed-window counter: INCR + set expiry on first hit, return count+ttl.
const LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
return {c, ttl}
`;

/**
 * Per-user, fixed-window rate limiting backed by Redis. Runs after
 * authentication so the bucket is keyed by user id. Fails open (allows the
 * request) if Redis is unreachable, logging the incident — availability is
 * preferred over hard-blocking when the limiter itself is down.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RateLimitGuard.name);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const res = context.switchToHttp().getResponse<Response>();

    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    const limit = options?.limit ?? this.config.get<number>('rateLimit.default') ?? 120;
    const bucket = options?.name ?? 'default';

    const userId = req.user?.sub ?? req.ip ?? 'anonymous';
    const window = Math.floor(Date.now() / WINDOW_MS);
    const redisKey = `ratelimit:${bucket}:${userId}:${window}`;

    let count: number;
    let ttl: number;
    try {
      const result = (await this.redis.eval(
        LUA,
        1,
        redisKey,
        WINDOW_MS.toString(),
      )) as [number, number];
      count = result[0];
      ttl = result[1];
    } catch (err) {
      this.logger.error({ err }, 'Rate limiter unavailable, failing open');
      return true;
    }

    const remaining = Math.max(0, limit - count);
    const resetSec = Math.ceil((Date.now() + (ttl > 0 ? ttl : WINDOW_MS)) / 1000);

    res.setHeader('X-RateLimit-Limit', limit);
    res.setHeader('X-RateLimit-Remaining', remaining);
    res.setHeader('X-RateLimit-Reset', resetSec);

    if (count > limit) {
      const retryAfter = Math.ceil((ttl > 0 ? ttl : WINDOW_MS) / 1000);
      res.setHeader('Retry-After', retryAfter);
      throw new HttpException(
        {
          message: 'Rate limit exceeded',
          code: 'RATE_LIMIT_EXCEEDED',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
