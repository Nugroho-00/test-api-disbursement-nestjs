import { DisbursementStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class ListDisbursementsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(DisbursementStatus, {
    message:
      'status must be one of PENDING, PROCESSING, SUCCESS, FAILED, REJECTED, APPROVED',
  })
  status?: DisbursementStatus;

  @IsOptional()
  @IsString()
  bank_code?: string;

  @IsOptional()
  @IsISO8601({ strict: false }, { message: 'date_from must be YYYY-MM-DD' })
  date_from?: string;

  @IsOptional()
  @IsISO8601({ strict: false }, { message: 'date_to must be YYYY-MM-DD' })
  date_to?: string;

  @IsOptional()
  @IsString()
  created_by?: string;

  @IsOptional()
  @IsIn(['created_at', 'amount', 'updated_at'])
  sort_by: 'created_at' | 'amount' | 'updated_at' = 'created_at';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sort_order: 'asc' | 'desc' = 'desc';
}
