import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MIN_DISBURSEMENT_AMOUNT, SUPPORTED_BANK_CODES } from '../domain/disbursement.constants';

export class CreateDisbursementDto {
  @ApiProperty({ example: 'Budi Santoso', description: 'Recipient full name' })
  @IsString()
  @IsNotEmpty()
  recipient_name!: string;

  @ApiProperty({ example: '1234567890', description: 'Destination account number (6-20 digits)' })
  @IsString()
  @Matches(/^[0-9]{6,20}$/, {
    message: 'account_number must be 6-20 digits',
  })
  account_number!: string;

  @ApiProperty({
    example: SUPPORTED_BANK_CODES[0],
    enum: SUPPORTED_BANK_CODES as unknown as string[],
    description: 'Destination bank code',
  })
  @IsIn(SUPPORTED_BANK_CODES as unknown as string[], {
    message: `bank_code must be one of: ${SUPPORTED_BANK_CODES.join(', ')}`,
  })
  bank_code!: string;

  @ApiProperty({
    example: 150000,
    minimum: Number(MIN_DISBURSEMENT_AMOUNT),
    description: 'Amount in rupiah (integer, no decimals)',
  })
  @IsInt({ message: 'amount must be an integer (rupiah)' })
  @Min(Number(MIN_DISBURSEMENT_AMOUNT), {
    message: `amount harus minimal ${MIN_DISBURSEMENT_AMOUNT}`,
  })
  amount!: number;

  @ApiPropertyOptional({ example: 'Invoice #INV-001', description: 'Optional free-text note' })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({
    example: '2026-07-01T09:00:00.000Z',
    description: 'Optional ISO 8601 datetime to schedule the disbursement',
  })
  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'scheduled_at must be a valid ISO 8601 datetime' })
  scheduled_at?: string;
}
