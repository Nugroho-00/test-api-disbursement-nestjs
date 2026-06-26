import {
  ConflictException,
  ExecutionContext,
  UnprocessableEntityException,
  CallHandler,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { firstValueFrom, of } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';

const KEY = '550e8400-e29b-41d4-a716-446655440000';

function hashOf(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify({ method, path, body }))
    .digest('hex');
}

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('unique', {
    code: 'P2002',
    clientVersion: '5.22.0',
  });
}

describe('IdempotencyInterceptor', () => {
  let prisma: any;
  let interceptor: IdempotencyInterceptor;
  let res: any;

  const body = { amount: 1 };
  const expectedHash = hashOf('POST', '/disbursements', body);

  const buildContext = (headers: Record<string, string>): ExecutionContext => {
    const req = {
      method: 'POST',
      path: '/disbursements',
      headers,
      body,
      user: { sub: 'u1' },
    };
    return {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
  };

  const next = (value: unknown): CallHandler => ({
    handle: jest.fn(() => of(value)),
  });

  beforeEach(() => {
    prisma = {
      idempotencyKey: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({}),
      },
    };
    const config = { get: () => 24 } as unknown as ConfigService;
    const reflector = {
      getAllAndOverride: jest.fn(() => true),
    } as unknown as Reflector;
    interceptor = new IdempotencyInterceptor(prisma, config, reflector);
    res = { status: jest.fn(), setHeader: jest.fn(), statusCode: 201 };
  });

  it('proceeds normally and stores the response on first use of a key', async () => {
    prisma.idempotencyKey.create.mockResolvedValue({});
    const handler = next({ success: true, data: { id: 'DSB-1' } });

    const result = await interceptor.intercept(buildContext({ 'idempotency-key': KEY }), handler);
    const emitted = await firstValueFrom(result);

    expect(emitted).toEqual({ success: true, data: { id: 'DSB-1' } });
    expect(handler.handle).toHaveBeenCalled();
    expect(prisma.idempotencyKey.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ completedAt: expect.any(Date) }),
      }),
    );
  });

  it('replays the stored response for a completed key without re-running the handler', async () => {
    prisma.idempotencyKey.create.mockRejectedValue(p2002());
    prisma.idempotencyKey.findUnique.mockResolvedValue({
      requestHash: expectedHash,
      completedAt: new Date(),
      statusCode: 201,
      responseBody: { success: true, data: { id: 'DSB-1' } },
    });
    const handler = next({ should: 'not run' });

    const result = await interceptor.intercept(buildContext({ 'idempotency-key': KEY }), handler);
    const emitted = await firstValueFrom(result);

    expect(emitted).toEqual({ success: true, data: { id: 'DSB-1' } });
    expect(handler.handle).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith('X-Idempotent-Replayed', 'true');
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('rejects with 422 when the same key is reused with a different payload', async () => {
    prisma.idempotencyKey.create.mockRejectedValue(p2002());
    prisma.idempotencyKey.findUnique.mockResolvedValue({
      requestHash: 'a-different-hash',
      completedAt: new Date(),
      statusCode: 201,
      responseBody: {},
    });

    await expect(
      interceptor.intercept(buildContext({ 'idempotency-key': KEY }), next({})),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects with 409 when a request with the key is still in progress', async () => {
    prisma.idempotencyKey.create.mockRejectedValue(p2002());
    prisma.idempotencyKey.findUnique.mockResolvedValue({
      requestHash: expectedHash,
      completedAt: null,
      statusCode: null,
      responseBody: null,
    });

    await expect(
      interceptor.intercept(buildContext({ 'idempotency-key': KEY }), next({})),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects an invalid (non-UUID) Idempotency-Key with 422', async () => {
    await expect(
      interceptor.intercept(buildContext({ 'idempotency-key': 'not-a-uuid' }), next({})),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('proceeds without idempotency when no key is supplied', async () => {
    const handler = next({ ok: true });
    const result = await interceptor.intercept(buildContext({}), handler);
    await firstValueFrom(result);

    expect(handler.handle).toHaveBeenCalled();
    expect(prisma.idempotencyKey.create).not.toHaveBeenCalled();
  });
});
