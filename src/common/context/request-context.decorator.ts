import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../modules/auth/interfaces/authenticated-user.interface';

export interface RequestContext {
  requestId: string;
  ip: string;
  /** Username of the authenticated actor, when present. */
  actor?: string;
  user?: AuthenticatedUser;
}

/**
 * Extracts a small, explicit context object (request id, ip, actor) from the
 * request. Passed from controllers into services so audit rows can record who
 * did what, from where, under which request id — without leaking the whole
 * `Request` object into the service layer.
 */
export const ReqContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestContext => {
    const req = ctx.switchToHttp().getRequest<Request & { id?: string; user?: AuthenticatedUser }>();
    return {
      requestId: (req.id as string) ?? '',
      ip: req.ip ?? req.socket?.remoteAddress ?? 'unknown',
      actor: req.user?.username,
      user: req.user,
    };
  },
);
