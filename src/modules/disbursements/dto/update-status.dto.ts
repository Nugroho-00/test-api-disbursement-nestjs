import { DisbursementStatus } from '@prisma/client';
import { IsIn, IsOptional, IsString } from 'class-validator';

/** Only these target statuses may be set through the API. */
export const SETTABLE_STATUSES = [
  DisbursementStatus.APPROVED,
  DisbursementStatus.REJECTED,
] as const;

export class UpdateStatusDto {
  @IsIn(SETTABLE_STATUSES as unknown as string[], {
    message: 'status must be APPROVED or REJECTED',
  })
  status!: (typeof SETTABLE_STATUSES)[number];

  @IsOptional()
  @IsString()
  note?: string;
}
