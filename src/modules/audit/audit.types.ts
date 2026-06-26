import { Prisma } from '@prisma/client';

export type AuditAction =
  | 'created'
  | 'status_changed'
  | 'deleted'
  | 'transfer_processing'
  | 'transfer_succeeded'
  | 'transfer_failed';

export interface AuditLogInput {
  entityType: string;
  entityId: string;
  action: AuditAction;
  actor: string;
  ipAddress?: string;
  requestId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  metadata?: Prisma.InputJsonValue;
}
