import { Role } from '@prisma/client';

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: Role;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
}
