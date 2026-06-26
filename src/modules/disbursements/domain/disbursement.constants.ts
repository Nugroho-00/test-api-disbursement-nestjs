import { DisbursementStatus } from '@prisma/client';

/** Banks accepted by the platform. */
export const SUPPORTED_BANK_CODES = [
  'BCA',
  'MANDIRI',
  'BNI',
  'BRI',
  'BSI',
  'CIMB',
  'PERMATA',
  'DANAMON',
] as const;

export const MIN_DISBURSEMENT_AMOUNT = 10_000n;

/** Statuses that can never be changed again. */
export const FINAL_STATUSES: DisbursementStatus[] = [
  DisbursementStatus.SUCCESS,
  DisbursementStatus.FAILED,
  DisbursementStatus.REJECTED,
];

/** Maximum days ahead a disbursement may be scheduled. */
export const MAX_SCHEDULE_DAYS_AHEAD = 7;

export const REFERENCE_SEQUENCE = 'disbursement_ref_seq';
