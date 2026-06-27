import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { DisbursementsService } from './disbursements.service';
import { CreateDisbursementDto } from './dto/create-disbursement.dto';
import { BatchDisbursementDto } from './dto/batch-disbursement.dto';
import { ListDisbursementsQueryDto } from './dto/list-disbursements-query.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  ReqContext,
  RequestContext,
} from '../../common/context/request-context.decorator';
import { Idempotent } from '../idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../idempotency/idempotency.interceptor';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: false,
  description: 'Optional UUID v4. Re-sending the same key replays the original response.',
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Disbursements')
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@Controller('disbursements')
export class DisbursementsController {
  constructor(private readonly service: DisbursementsService) {}

  @Post()
  @RateLimit({ name: 'disbursement_create', limit: 30 })
  @Idempotent()
  @UseInterceptors(IdempotencyInterceptor)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a single disbursement' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiCreatedResponse({ description: 'Disbursement created and queued' })
  @ApiConflictResponse({ description: 'Idempotency key still in progress' })
  @ApiUnprocessableEntityResponse({ description: 'Idempotency key reused with a different payload' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async create(
    @Body() dto: CreateDisbursementDto,
    @ReqContext() ctx: RequestContext,
  ) {
    const data = await this.service.create(dto, ctx);
    return { success: true, data };
  }

  @Post('batch')
  @RateLimit({ name: 'disbursement_batch', limit: 5 })
  @Idempotent()
  @UseInterceptors(IdempotencyInterceptor)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create up to 50 disbursements (partial success)',
    description: 'Valid items are created; invalid items are returned with their errors.',
  })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiCreatedResponse({ description: 'Batch processed; see per-item results' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async batch(
    @Body() dto: BatchDisbursementDto,
    @ReqContext() ctx: RequestContext,
  ) {
    const data = await this.service.batch(dto.disbursements, ctx);
    return { success: true, data };
  }

  @Get()
  @ApiOperation({ summary: 'List disbursements with filters and pagination' })
  @ApiOkResponse({ description: 'Paginated list of disbursements' })
  async list(@Query() query: ListDisbursementsQueryDto) {
    const result = await this.service.list(query);
    return { success: true, ...result };
  }

  @Patch(':id/status')
  @Roles(Role.admin, Role.superadmin)
  @ApiOperation({ summary: 'Approve or reject a disbursement (admin/superadmin)' })
  @ApiParam({ name: 'id', format: 'uuid', description: 'Disbursement id' })
  @ApiOkResponse({ description: 'Status updated' })
  @ApiForbiddenResponse({ description: 'Requires admin or superadmin role' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStatusDto,
    @ReqContext() ctx: RequestContext,
  ) {
    const data = await this.service.updateStatus(id, dto, ctx);
    return { success: true, data };
  }

  @Delete(':id')
  @Roles(Role.superadmin)
  @ApiOperation({ summary: 'Soft-delete a disbursement (superadmin)' })
  @ApiParam({ name: 'id', format: 'uuid', description: 'Disbursement id' })
  @ApiOkResponse({ description: 'Disbursement deleted' })
  @ApiForbiddenResponse({ description: 'Requires superadmin role' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ReqContext() ctx: RequestContext,
  ) {
    const data = await this.service.remove(id, ctx);
    return { success: true, data };
  }
}
