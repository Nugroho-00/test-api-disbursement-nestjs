import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { createHash } from 'crypto';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { IDEMPOTENT_KEY } from './idempotent.decorator';

const HEADER = 'idempotency-key';
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Database-backed idempotency for mutating POST endpoints.
 *
 * - No key  -> behaves normally (no guarantee).
 * - New key -> insert an "in-progress" row (the unique (user, key) constraint
 *   makes concurrent first-requests race-safe), run the handler, then persist
 *   the response for replay.
 * - Replayed key (completed) -> return the stored response with
 *   `X-Idempotent-Replayed: true`, without re-running the handler.
 * - Same key, different payload -> 422.
 * - Same key, still in progress -> 409.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const enabled = this.reflector.getAllAndOverride<boolean>(IDEMPOTENT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!enabled) return next.handle();

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const res = context.switchToHttp().getResponse<Response>();

    const rawKey = req.headers[HEADER];
    const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (!key) {
      // No key supplied: proceed without idempotency guarantee.
      return next.handle();
    }
    if (!UUID_V4.test(key)) {
      throw new UnprocessableEntityException('Idempotency-Key must be a valid UUID v4');
    }

    const userId = req.user?.sub ?? 'anonymous';
    const requestHash = this.hashRequest(req);
    const ttlHours = this.config.get<number>('idempotencyTtlHours') ?? 24;
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);

    // Attempt to claim the key. The unique constraint resolves races.
    try {
      await this.prisma.idempotencyKey.create({
        data: {
          key,
          userId,
          method: req.method,
          path: req.path,
          requestHash,
          expiresAt,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        return this.handleExisting(key, userId, requestHash, res);
      }
      throw e;
    }

    // We own the key: run the handler and persist its response for replay.
    return next.handle().pipe(
      tap({
        next: async (body) => {
          await this.prisma.idempotencyKey
            .update({
              where: { userId_key: { userId, key } },
              data: {
                statusCode: res.statusCode,
                responseBody: (body ?? null) as Prisma.InputJsonValue,
                completedAt: new Date(),
              },
            })
            .catch(() => undefined);
        },
        error: async () => {
          // Release the key so the client can safely retry after a failure.
          await this.prisma.idempotencyKey
            .deleteMany({ where: { userId, key } })
            .catch(() => undefined);
        },
      }),
    );
  }

  private async handleExisting(
    key: string,
    userId: string,
    requestHash: string,
    res: Response,
  ): Promise<Observable<unknown>> {
    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
    });

    if (!existing) {
      // Expired/cleaned between create-conflict and read; treat as conflict.
      throw new ConflictException('Idempotency key is being processed');
    }

    if (existing.requestHash !== requestHash) {
      throw new UnprocessableEntityException(
        'Idempotency-Key already used with a different request payload',
      );
    }

    if (!existing.completedAt) {
      throw new ConflictException(
        'A request with this Idempotency-Key is already in progress',
      );
    }

    res.status(existing.statusCode ?? 200);
    res.setHeader('X-Idempotent-Replayed', 'true');
    return of(existing.responseBody);
  }

  private hashRequest(req: Request): string {
    const payload = JSON.stringify({
      method: req.method,
      path: req.path,
      body: req.body ?? {},
    });
    return createHash('sha256').update(payload).digest('hex');
  }
}
