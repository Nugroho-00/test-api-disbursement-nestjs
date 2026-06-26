import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DisbursementStatus, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  DISBURSEMENT_QUEUE,
  DisbursementQueue,
} from '../worker/queue/disbursement-queue.interface';
import { RequestContext } from '../../common/context/request-context.decorator';
import { CreateDisbursementDto } from './dto/create-disbursement.dto';
import { ListDisbursementsQueryDto } from './dto/list-disbursements-query.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import {
  MAX_SCHEDULE_DAYS_AHEAD,
  REFERENCE_SEQUENCE,
} from './domain/disbursement.constants';
import { calculateAdminFee } from './domain/fee-calculator';
import { toDisbursementResponse } from './disbursement.mapper';

const PUBLIC_STATUS_KEYS: DisbursementStatus[] = [
  DisbursementStatus.PENDING,
  DisbursementStatus.PROCESSING,
  DisbursementStatus.SUCCESS,
  DisbursementStatus.FAILED,
  DisbursementStatus.REJECTED,
];

@Injectable()
export class DisbursementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(DISBURSEMENT_QUEUE) private readonly queue: DisbursementQueue,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(DisbursementsService.name);
  }

  async create(dto: CreateDisbursementDto, ctx: RequestContext) {
    const disbursement = await this.prisma.$transaction((tx) =>
      this.persistOne(tx, dto, ctx),
    );
    this.logger.info(
      { id: disbursement.id, reference: disbursement.reference },
      'Disbursement created',
    );
    return toDisbursementResponse(disbursement);
  }

  async batch(items: unknown[], ctx: RequestContext) {
    const results: Array<
      | { index: number; status: 'created'; id: string; reference: string }
      | { index: number; status: 'failed'; error: string }
    > = [];
    let created = 0;
    let failed = 0;

    // Each item is processed independently in its own transaction — a failure
    // never rolls back successful items (partial success required).
    for (let index = 0; index < items.length; index++) {
      const dto = await this.validateItem(items[index]);
      if (typeof dto === 'string') {
        failed += 1;
        results.push({ index, status: 'failed', error: dto });
        continue;
      }
      try {
        const d = await this.prisma.$transaction((tx) =>
          this.persistOne(tx, dto, ctx),
        );
        created += 1;
        results.push({ index, status: 'created', id: d.id, reference: d.reference });
      } catch (e) {
        failed += 1;
        const message = e instanceof Error ? e.message : 'failed to create';
        results.push({ index, status: 'failed', error: message });
      }
    }

    return { created, failed, results };
  }

  async list(query: ListDisbursementsQueryDto) {
    const where = this.buildWhere(query);
    const skip = (query.page - 1) * query.limit;

    const [rows, total, sums, grouped] = await this.prisma.$transaction([
      this.prisma.disbursement.findMany({
        where,
        orderBy: { [this.sortColumn(query.sort_by)]: query.sort_order },
        skip,
        take: query.limit,
      }),
      this.prisma.disbursement.count({ where }),
      this.prisma.disbursement.aggregate({
        where,
        _sum: { amount: true, adminFee: true },
      }),
      this.prisma.disbursement.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
    ]);

    const countByStatus = this.buildStatusCounts(
      grouped as Array<{ status: DisbursementStatus; _count: { _all: number } }>,
    );

    return {
      data: rows.map(toDisbursementResponse),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: Math.ceil(total / query.limit),
        summary: {
          total_amount: Number(sums._sum.amount ?? 0n),
          total_admin_fee: Number(sums._sum.adminFee ?? 0n),
          count_by_status: countByStatus,
        },
      },
    };
  }

  async updateStatus(id: string, dto: UpdateStatusDto, ctx: RequestContext) {
    const current = await this.prisma.disbursement.findFirst({
      where: { id, deletedAt: null },
    });
    if (!current) {
      throw new NotFoundException('Disbursement not found');
    }
    if (current.status !== DisbursementStatus.PENDING) {
      // Already approved/rejected/processing/final.
      throw new ConflictException(
        `Disbursement cannot be ${dto.status.toLowerCase()} from status ${current.status}`,
      );
    }

    // Optimistic, concurrency-safe transition: the conditional WHERE guarantees
    // only one of N concurrent requests succeeds (count === 1); the rest get 0.
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.disbursement.updateMany({
        where: {
          id,
          status: DisbursementStatus.PENDING,
          version: current.version,
          deletedAt: null,
        },
        data: {
          status: dto.status,
          version: { increment: 1 },
        },
      });

      if (result.count === 0) {
        throw new ConflictException(
          'Disbursement was modified by another request, please retry',
        );
      }

      const row = await tx.disbursement.findUniqueOrThrow({ where: { id } });

      await this.audit.log(
        {
          entityType: 'disbursement',
          entityId: id,
          action: 'status_changed',
          actor: ctx.actor ?? 'unknown',
          ipAddress: ctx.ip,
          requestId: ctx.requestId,
          before: { status: current.status },
          after: { status: dto.status },
          metadata: dto.note ? { note: dto.note } : undefined,
        },
        tx,
      );

      return row;
    });

    // Enqueue the async bank transfer only after the approval is committed.
    if (updated.status === DisbursementStatus.APPROVED) {
      await this.queue.enqueueTransfer({ disbursementId: updated.id });
      this.logger.info({ id: updated.id }, 'Approved disbursement enqueued for transfer');
    }

    return toDisbursementResponse(updated);
  }

  async remove(id: string, ctx: RequestContext) {
    const current = await this.prisma.disbursement.findFirst({
      where: { id, deletedAt: null },
    });
    if (!current) {
      throw new NotFoundException('Disbursement not found');
    }
    if (current.status !== DisbursementStatus.PENDING) {
      throw new ConflictException('Only PENDING disbursements can be deleted');
    }

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.disbursement.updateMany({
        where: { id, status: DisbursementStatus.PENDING, deletedAt: null },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw new ConflictException('Disbursement was modified by another request');
      }
      await this.audit.log(
        {
          entityType: 'disbursement',
          entityId: id,
          action: 'deleted',
          actor: ctx.actor ?? 'unknown',
          ipAddress: ctx.ip,
          requestId: ctx.requestId,
          before: { status: current.status, deleted_at: null },
          after: { deleted_at: new Date().toISOString() },
        },
        tx,
      );
    });

    this.logger.info({ id }, 'Disbursement soft-deleted');
    return { id, deleted: true };
  }

  // ---- internals -----------------------------------------------------------

  private async persistOne(
    tx: Prisma.TransactionClient,
    dto: CreateDisbursementDto,
    ctx: RequestContext,
  ) {
    const scheduledAt = this.parseScheduledAt(dto.scheduled_at);
    const amount = BigInt(dto.amount);
    const adminFee = calculateAdminFee(amount);
    const reference = await this.nextReference(tx);

    const disbursement = await tx.disbursement.create({
      data: {
        reference,
        recipientName: dto.recipient_name,
        accountNumber: dto.account_number,
        bankCode: dto.bank_code,
        amount,
        adminFee,
        note: dto.note,
        scheduledAt,
        status: DisbursementStatus.PENDING,
        createdBy: ctx.user?.sub ?? ctx.actor ?? 'system',
        createdByUsername: ctx.actor ?? 'system',
      },
    });

    await this.audit.log(
      {
        entityType: 'disbursement',
        entityId: disbursement.id,
        action: 'created',
        actor: ctx.actor ?? 'unknown',
        ipAddress: ctx.ip,
        requestId: ctx.requestId,
        after: {
          status: disbursement.status,
          amount: Number(amount),
          admin_fee: Number(adminFee),
        },
      },
      tx,
    );

    return disbursement;
  }

  private async nextReference(tx: Prisma.TransactionClient): Promise<string> {
    // Sequence name is a constant (not user input) — safe to interpolate.
    const rows = await tx.$queryRawUnsafe<Array<{ nextval: bigint }>>(
      `SELECT nextval('${REFERENCE_SEQUENCE}') AS nextval`,
    );
    const seq = rows[0].nextval;
    return `DSB-${seq.toString().padStart(6, '0')}`;
  }

  private parseScheduledAt(value?: string): Date | undefined {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('scheduled_at is not a valid datetime');
    }
    const now = Date.now();
    if (date.getTime() <= now) {
      throw new BadRequestException('scheduled_at must be in the future');
    }
    const maxAhead = now + MAX_SCHEDULE_DAYS_AHEAD * 24 * 3600 * 1000;
    if (date.getTime() > maxAhead) {
      throw new BadRequestException(
        `scheduled_at cannot be more than ${MAX_SCHEDULE_DAYS_AHEAD} days ahead`,
      );
    }
    return date;
  }

  private async validateItem(item: unknown): Promise<CreateDisbursementDto | string> {
    const dto = plainToInstance(CreateDisbursementDto, item, {
      enableImplicitConversion: true,
    });
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: false,
    });
    if (errors.length > 0) {
      const first = errors[0];
      const constraints = first.constraints
        ? Object.values(first.constraints)[0]
        : `invalid field ${first.property}`;
      return constraints;
    }
    return dto;
  }

  private buildWhere(query: ListDisbursementsQueryDto): Prisma.DisbursementWhereInput {
    const where: Prisma.DisbursementWhereInput = { deletedAt: null };
    if (query.status) where.status = query.status;
    if (query.bank_code) where.bankCode = query.bank_code;
    if (query.created_by) where.createdByUsername = query.created_by;
    if (query.search) {
      where.recipientName = { contains: query.search, mode: 'insensitive' };
    }
    if (query.date_from || query.date_to) {
      where.createdAt = {};
      if (query.date_from) where.createdAt.gte = new Date(query.date_from);
      if (query.date_to) {
        const to = new Date(query.date_to);
        to.setHours(23, 59, 59, 999);
        where.createdAt.lte = to;
      }
    }
    return where;
  }

  private sortColumn(sortBy: string): 'createdAt' | 'amount' | 'updatedAt' {
    switch (sortBy) {
      case 'amount':
        return 'amount';
      case 'updated_at':
        return 'updatedAt';
      default:
        return 'createdAt';
    }
  }

  private buildStatusCounts(
    grouped: Array<{ status: DisbursementStatus; _count: { _all: number } }>,
  ): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const key of PUBLIC_STATUS_KEYS) counts[key] = 0;
    for (const row of grouped) {
      // APPROVED is a brief internal state; fold it into PROCESSING for reporting.
      const key =
        row.status === DisbursementStatus.APPROVED
          ? DisbursementStatus.PROCESSING
          : row.status;
      counts[key] = (counts[key] ?? 0) + row._count._all;
    }
    return counts;
  }
}
