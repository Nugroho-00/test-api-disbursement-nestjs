import { Inject, Injectable } from '@nestjs/common';
import { DisbursementStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BANK_CLIENT, BankClient } from './bank-client.interface';

const SYSTEM_ACTOR = 'system';

/**
 * Business logic for executing an approved disbursement against the bank.
 * Status transitions are guarded so they remain correct regardless of how many
 * times the queue replays a job (retries are idempotent at the status level).
 */
@Injectable()
export class BankTransferService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BANK_CLIENT) private readonly bankClient: BankClient,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BankTransferService.name);
  }

  /**
   * Runs a single transfer attempt. Throws on a (simulated) transport failure
   * so the queue can retry with backoff. Returns silently if the disbursement
   * is no longer in a processable state.
   */
  async processAttempt(disbursementId: string): Promise<void> {
    const moved = await this.markProcessing(disbursementId);
    if (!moved) {
      this.logger.warn(
        { disbursementId },
        'Disbursement not in a processable state, skipping',
      );
      return;
    }

    const disbursement = await this.prisma.disbursement.findUnique({
      where: { id: disbursementId },
    });
    if (!disbursement) return;

    await this.bankClient.transfer({
      disbursementId: disbursement.id,
      reference: disbursement.reference,
      accountNumber: disbursement.accountNumber,
      bankCode: disbursement.bankCode,
      amount: disbursement.amount,
    });

    await this.markSuccess(disbursementId);
  }

  /** Called by the queue adapter once all retries are exhausted. */
  async markPermanentlyFailed(disbursementId: string, reason: string): Promise<void> {
    const result = await this.prisma.disbursement.updateMany({
      where: {
        id: disbursementId,
        status: DisbursementStatus.PROCESSING,
      },
      data: {
        status: DisbursementStatus.FAILED,
        failureReason: reason,
        processedAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (result.count > 0) {
      await this.audit.log({
        entityType: 'disbursement',
        entityId: disbursementId,
        action: 'transfer_failed',
        actor: SYSTEM_ACTOR,
        after: { status: DisbursementStatus.FAILED },
        metadata: { reason },
      });
      this.logger.error({ disbursementId, reason }, 'Disbursement permanently failed');
    }
  }

  /** APPROVED -> PROCESSING (idempotent across retries). */
  private async markProcessing(disbursementId: string): Promise<boolean> {
    const result = await this.prisma.disbursement.updateMany({
      where: {
        id: disbursementId,
        status: { in: [DisbursementStatus.APPROVED, DisbursementStatus.PROCESSING] },
        deletedAt: null,
      },
      data: {
        status: DisbursementStatus.PROCESSING,
        attempts: { increment: 1 },
        version: { increment: 1 },
      },
    });
    return result.count > 0;
  }

  private async markSuccess(disbursementId: string): Promise<void> {
    const result = await this.prisma.disbursement.updateMany({
      where: {
        id: disbursementId,
        status: DisbursementStatus.PROCESSING,
      },
      data: {
        status: DisbursementStatus.SUCCESS,
        processedAt: new Date(),
        failureReason: null,
        version: { increment: 1 },
      },
    });

    if (result.count > 0) {
      await this.audit.log({
        entityType: 'disbursement',
        entityId: disbursementId,
        action: 'transfer_succeeded',
        actor: SYSTEM_ACTOR,
        after: { status: DisbursementStatus.SUCCESS },
      });
      this.logger.info({ disbursementId }, 'Disbursement transfer succeeded');
    }
  }
}
