import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogInput } from './audit.types';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

type PrismaClientOrTx = PrismaService | Prisma.TransactionClient;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records an audit entry. Accepts an optional transaction client so the audit
   * row is written atomically with the mutation it describes.
   */
  async log(input: AuditLogInput, tx?: PrismaClientOrTx): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        actor: input.actor,
        ipAddress: input.ipAddress,
        requestId: input.requestId,
        before: input.before ?? Prisma.JsonNull,
        after: input.after ?? Prisma.JsonNull,
        metadata: input.metadata ?? Prisma.JsonNull,
      },
    });
  }

  async find(query: AuditLogQueryDto) {
    const where: Prisma.AuditLogWhereInput = {};
    if (query.entity_id) where.entityId = query.entity_id;
    if (query.actor) where.actor = query.actor;
    if (query.action) where.action = query.action;
    if (query.date_from || query.date_to) {
      where.createdAt = {};
      if (query.date_from) where.createdAt.gte = new Date(query.date_from);
      if (query.date_to) {
        const to = new Date(query.date_to);
        to.setHours(23, 59, 59, 999);
        where.createdAt.lte = to;
      }
    }

    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data: rows,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: Math.ceil(total / query.limit),
      },
    };
  }
}
