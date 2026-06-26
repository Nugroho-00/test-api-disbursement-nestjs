import { DisbursementStatus } from '@prisma/client';

/**
 * Single source of truth for the disbursement state machine.
 *
 *   PENDING   -> APPROVED | REJECTED
 *   APPROVED  -> PROCESSING
 *   PROCESSING-> SUCCESS | FAILED
 *   (SUCCESS, FAILED, REJECTED are terminal)
 *
 * Kept as a pure function so it can be unit-tested in isolation; the database
 * conditional update enforces the same rule under concurrency.
 */
export const ALLOWED_TRANSITIONS: Record<DisbursementStatus, DisbursementStatus[]> = {
  [DisbursementStatus.PENDING]: [
    DisbursementStatus.APPROVED,
    DisbursementStatus.REJECTED,
  ],
  [DisbursementStatus.APPROVED]: [DisbursementStatus.PROCESSING],
  [DisbursementStatus.PROCESSING]: [
    DisbursementStatus.SUCCESS,
    DisbursementStatus.FAILED,
  ],
  [DisbursementStatus.SUCCESS]: [],
  [DisbursementStatus.FAILED]: [],
  [DisbursementStatus.REJECTED]: [],
};

export function canTransition(
  from: DisbursementStatus,
  to: DisbursementStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isFinal(status: DisbursementStatus): boolean {
  return ALLOWED_TRANSITIONS[status]?.length === 0;
}
