import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import {
  BankTransferJob,
  DisbursementQueue,
} from './disbursement-queue.interface';
import { BankTransferService } from '../bank-transfer.service';

/**
 * In-memory queue adapter. Implements the same retry + exponential-backoff
 * semantics as the BullMQ adapter so the business logic behaves identically
 * regardless of driver. Suitable for single-instance dev/test only — state is
 * lost on restart and not shared between processes.
 */
@Injectable()
export class InMemoryQueueAdapter implements DisbursementQueue {
  private pending = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly bankTransfer: BankTransferService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InMemoryQueueAdapter.name);
  }

  async enqueueTransfer(job: BankTransferJob): Promise<void> {
    this.pending += 1;
    // Fire-and-forget; the caller (approval endpoint) must not block on the
    // transfer. Errors are handled internally via the retry loop.
    void this.runWithRetries(job).finally(() => {
      this.pending = Math.max(0, this.pending - 1);
    });
  }

  private async runWithRetries(job: BankTransferJob): Promise<void> {
    const maxRetries = this.config.get<number>('bank.maxRetries') ?? 3;
    const backoffBase = this.config.get<number>('bank.backoffBaseMs') ?? 1000;
    const maxAttempts = maxRetries + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.bankTransfer.processAttempt(job.disbursementId);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown error';
        const exhausted = attempt >= maxAttempts;
        this.logger.warn(
          { disbursementId: job.disbursementId, attempt, exhausted },
          `Transfer attempt failed: ${message}`,
        );
        if (exhausted) {
          await this.bankTransfer.markPermanentlyFailed(job.disbursementId, message);
          return;
        }
        // Exponential backoff: base * 2^(attempt-1) => 1s, 2s, 4s...
        const delay = backoffBase * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  async getPendingCount(): Promise<number> {
    return this.pending;
  }

  async isHealthy(): Promise<boolean> {
    return true;
  }
}
