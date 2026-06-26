import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Queue, Worker, Job, ConnectionOptions } from 'bullmq';
import {
  BankTransferJob,
  DISBURSEMENT_QUEUE_NAME,
  DisbursementQueue,
} from './disbursement-queue.interface';
import { BankTransferService } from '../bank-transfer.service';

/**
 * BullMQ-backed queue adapter (Redis). Retry + exponential backoff are handled
 * natively by BullMQ; after the configured attempts are exhausted the job is
 * marked permanently failed.
 */
@Injectable()
export class BullMqQueueAdapter
  implements DisbursementQueue, OnModuleInit, OnModuleDestroy
{
  private queue!: Queue<BankTransferJob>;
  private worker!: Worker<BankTransferJob>;

  constructor(
    private readonly config: ConfigService,
    private readonly bankTransfer: BankTransferService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BullMqQueueAdapter.name);
  }

  onModuleInit(): void {
    const connection: ConnectionOptions = {
      host: this.config.get<string>('redis.host'),
      port: this.config.get<number>('redis.port'),
      password: this.config.get<string>('redis.password') || undefined,
    };

    const maxRetries = this.config.get<number>('bank.maxRetries') ?? 3;
    const backoffBase = this.config.get<number>('bank.backoffBaseMs') ?? 1000;

    this.queue = new Queue<BankTransferJob>(DISBURSEMENT_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: maxRetries + 1, // 1 initial + N retries
        backoff: { type: 'exponential', delay: backoffBase },
        removeOnComplete: true,
        removeOnFail: false,
      },
    });

    this.worker = new Worker<BankTransferJob>(
      DISBURSEMENT_QUEUE_NAME,
      async (job: Job<BankTransferJob>) => {
        await this.bankTransfer.processAttempt(job.data.disbursementId);
      },
      { connection },
    );

    this.worker.on('failed', (job, err) => {
      if (!job) return;
      const exhausted = job.attemptsMade >= (job.opts.attempts ?? 1);
      this.logger.warn(
        { disbursementId: job.data.disbursementId, attempt: job.attemptsMade, exhausted },
        `Transfer attempt failed: ${err.message}`,
      );
      if (exhausted) {
        void this.bankTransfer.markPermanentlyFailed(
          job.data.disbursementId,
          err.message,
        );
      }
    });

    this.logger.info('BullMQ disbursement worker started');
  }

  async enqueueTransfer(job: BankTransferJob): Promise<void> {
    await this.queue.add('transfer', job, { jobId: job.disbursementId });
  }

  async getPendingCount(): Promise<number> {
    const counts = await this.queue.getJobCounts('waiting', 'delayed', 'active');
    return (counts.waiting ?? 0) + (counts.delayed ?? 0) + (counts.active ?? 0);
  }

  async isHealthy(): Promise<boolean> {
    try {
      // Resolving job counts requires a live Redis round-trip.
      await this.queue.getJobCounts('waiting');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
