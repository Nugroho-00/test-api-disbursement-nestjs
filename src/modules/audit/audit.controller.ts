import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from './audit.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('audit-logs')
@Roles(Role.superadmin)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  async list(@Query() query: AuditLogQueryDto) {
    const result = await this.auditService.find(query);
    return { success: true, ...result };
  }
}
