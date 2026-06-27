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
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ListDisbursementsQueryDto {
  @ApiPropertyOptional({ example: 1, minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ description: 'Search by recipient name or account number' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: DisbursementStatus })
  @IsOptional()
  @IsEnum(DisbursementStatus, {
    message:
      'status must be one of PENDING, PROCESSING, SUCCESS, FAILED, REJECTED, APPROVED',
  })
  status?: DisbursementStatus;

  @ApiPropertyOptional({ description: 'Filter by bank code' })
  @IsOptional()
  @IsString()
  bank_code?: string;

  @ApiPropertyOptional({ example: '2026-06-01', description: 'Filter from date (inclusive)' })
  @IsOptional()
  @IsISO8601({ strict: false }, { message: 'date_from must be YYYY-MM-DD' })
  date_from?: string;

  @ApiPropertyOptional({ example: '2026-06-30', description: 'Filter to date (inclusive)' })
  @IsOptional()
  @IsISO8601({ strict: false }, { message: 'date_to must be YYYY-MM-DD' })
  date_to?: string;

  @ApiPropertyOptional({ description: 'Filter by creator username' })
  @IsOptional()
  @IsString()
  created_by?: string;

  @ApiPropertyOptional({
    enum: ['created_at', 'amount', 'updated_at'],
    default: 'created_at',
  })
  @IsOptional()
  @IsIn(['created_at', 'amount', 'updated_at'])
  sort_by: 'created_at' | 'amount' | 'updated_at' = 'created_at';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sort_order: 'asc' | 'desc' = 'desc';
}
