import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { CreateDisbursementDto } from './create-disbursement.dto';

/**
 * Batch validation is intentionally shallow here: the outer envelope (array,
 * size 1..50) is validated by the pipe, but each item is validated
 * individually inside the service so that one invalid item does not reject the
 * whole request (partial success is required).
 *
 * `@Type(() => Object)` is required: the global ValidationPipe runs with
 * `enableImplicitConversion: true`, which otherwise coerces each untyped array
 * element to the property's reflected `Array` type (turning every item into an
 * empty array). Declaring the element type as a plain object keeps the raw
 * payload intact for the per-item validation done in the service.
 */
export class BatchDisbursementDto {
  @ApiProperty({
    type: [CreateDisbursementDto],
    description: '1-50 disbursement items. Invalid items are rejected individually (partial success).',
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'disbursements must contain at least 1 item' })
  @ArrayMaxSize(50, { message: 'disbursements cannot exceed 50 items per request' })
  @Type(() => Object)
  disbursements!: Record<string, unknown>[];
}
