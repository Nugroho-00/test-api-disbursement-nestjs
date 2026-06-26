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

@Controller('disbursements')
export class DisbursementsController {
  constructor(private readonly service: DisbursementsService) {}

  @Post()
  @RateLimit({ name: 'disbursement_create', limit: 30 })
  @Idempotent()
  @UseInterceptors(IdempotencyInterceptor)
  @HttpCode(HttpStatus.CREATED)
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
  async batch(
    @Body() dto: BatchDisbursementDto,
    @ReqContext() ctx: RequestContext,
  ) {
    const data = await this.service.batch(dto.disbursements, ctx);
    return { success: true, data };
  }

  @Get()
  async list(@Query() query: ListDisbursementsQueryDto) {
    const result = await this.service.list(query);
    return { success: true, ...result };
  }

  @Patch(':id/status')
  @Roles(Role.admin, Role.superadmin)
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
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ReqContext() ctx: RequestContext,
  ) {
    const data = await this.service.remove(id, ctx);
    return { success: true, data };
  }
}
