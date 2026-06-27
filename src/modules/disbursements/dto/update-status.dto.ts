import { DisbursementStatus } from '@prisma/client';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Only these target statuses may be set through the API. */
export const SETTABLE_STATUSES = [
  DisbursementStatus.APPROVED,
  DisbursementStatus.REJECTED,
] as const;

export class UpdateStatusDto {
  @ApiProperty({
    enum: SETTABLE_STATUSES as unknown as string[],
    example: DisbursementStatus.APPROVED,
    description: 'New status: APPROVED or REJECTED',
  })
  @IsIn(SETTABLE_STATUSES as unknown as string[], {
    message: 'status must be APPROVED or REJECTED',
  })
  status!: (typeof SETTABLE_STATUSES)[number];

  @ApiPropertyOptional({ example: 'Verified by finance', description: 'Optional reason/note' })
  @IsOptional()
  @IsString()
  note?: string;
}
