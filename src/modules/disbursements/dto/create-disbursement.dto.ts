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
import { MIN_DISBURSEMENT_AMOUNT, SUPPORTED_BANK_CODES } from '../domain/disbursement.constants';

export class CreateDisbursementDto {
  @IsString()
  @IsNotEmpty()
  recipient_name!: string;

  @IsString()
  @Matches(/^[0-9]{6,20}$/, {
    message: 'account_number must be 6-20 digits',
  })
  account_number!: string;

  @IsIn(SUPPORTED_BANK_CODES as unknown as string[], {
    message: `bank_code must be one of: ${SUPPORTED_BANK_CODES.join(', ')}`,
  })
  bank_code!: string;

  @IsInt({ message: 'amount must be an integer (rupiah)' })
  @Min(Number(MIN_DISBURSEMENT_AMOUNT), {
    message: `amount harus minimal ${MIN_DISBURSEMENT_AMOUNT}`,
  })
  amount!: number;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'scheduled_at must be a valid ISO 8601 datetime' })
  scheduled_at?: string;
}
