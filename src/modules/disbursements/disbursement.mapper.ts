import { Disbursement } from '@prisma/client';

export interface DisbursementResponse {
  id: string;
  reference: string;
  recipient_name: string;
  account_number: string;
  bank_code: string;
  amount: number;
  admin_fee: number;
  note: string | null;
  status: string;
  scheduled_at: string | null;
  attempts: number;
  failure_reason: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function toDisbursementResponse(d: Disbursement): DisbursementResponse {
  return {
    id: d.id,
    reference: d.reference,
    recipient_name: d.recipientName,
    account_number: d.accountNumber,
    bank_code: d.bankCode,
    amount: Number(d.amount),
    admin_fee: Number(d.adminFee),
    note: d.note,
    status: d.status,
    scheduled_at: d.scheduledAt ? d.scheduledAt.toISOString() : null,
    attempts: d.attempts,
    failure_reason: d.failureReason,
    created_by: d.createdByUsername,
    created_at: d.createdAt.toISOString(),
    updated_at: d.updatedAt.toISOString(),
  };
}
