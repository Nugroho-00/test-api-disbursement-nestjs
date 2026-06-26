import { Role } from '@prisma/client';

/**
 * Shape attached to `req.user` after the JWT access token is verified.
 * Mirrors the access-token payload.
 */
export interface AuthenticatedUser {
  sub: string; // user id
  username: string;
  role: Role;
}
