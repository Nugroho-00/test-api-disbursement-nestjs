import { Module, Provider } from '@nestjs/common';
import { BANK_CLIENT } from './bank-client.interface';
import { SimulatedBankClient } from './simulated-bank.client';
import { BankTransferService } from './bank-transfer.service';
import { DISBURSEMENT_QUEUE } from './queue/disbursement-queue.interface';
import { BullMqQueueAdapter } from './queue/bullmq-queue.adapter';
import { InMemoryQueueAdapter } from './queue/in-memory-queue.adapter';

/**
 * Wires the bank transfer worker. Only the configured queue driver is
 * instantiated, so the unused adapter never opens a Redis connection. Swapping
 * drivers (or adding a RabbitMQ/SQS adapter) touches this binding only — the
 * business logic in BankTransferService is untouched.
 */
const queueProvider: Provider =
  process.env.QUEUE_DRIVER === 'memory'
    ? { provide: DISBURSEMENT_QUEUE, useClass: InMemoryQueueAdapter }
    : { provide: DISBURSEMENT_QUEUE, useClass: BullMqQueueAdapter };

@Module({
  providers: [
    { provide: BANK_CLIENT, useClass: SimulatedBankClient },
    BankTransferService,
    queueProvider,
  ],
  exports: [DISBURSEMENT_QUEUE],
})
export class WorkerModule {}
