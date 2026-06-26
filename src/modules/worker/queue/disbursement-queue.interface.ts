export interface BankTransferJob {
  disbursementId: string;
}

/**
 * Queue port. The disbursement domain depends on this interface only; whether
 * it is backed by BullMQ (Redis) or an in-memory queue is an infrastructure
 * detail bound at module level. Swapping to RabbitMQ/SQS means writing a new
 * adapter — no business logic changes.
 */
export interface DisbursementQueue {
  enqueueTransfer(job: BankTransferJob): Promise<void>;
  getPendingCount(): Promise<number>;
  isHealthy(): Promise<boolean>;
}

export const DISBURSEMENT_QUEUE = Symbol('DISBURSEMENT_QUEUE');

export const DISBURSEMENT_QUEUE_NAME = 'disbursement-transfer';
