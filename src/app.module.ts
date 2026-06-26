import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import configuration from './config/configuration';
import { AppLoggerModule } from './common/logger/logger.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { RateLimitGuard } from './common/rate-limit/rate-limit.guard';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from './modules/auth/guards/roles.guard';
import { AuditModule } from './modules/audit/audit.module';
import { IdempotencyModule } from './modules/idempotency/idempotency.module';
import { WorkerModule } from './modules/worker/worker.module';
import { DisbursementsModule } from './modules/disbursements/disbursements.module';
import { HealthModule } from './modules/health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      cache: true,
    }),
    AppLoggerModule,
    PrismaModule,
    RedisModule,
    AuthModule,
    AuditModule,
    IdempotencyModule,
    WorkerModule,
    DisbursementsModule,
    HealthModule,
  ],
  providers: [
    // Guard order: authenticate -> rate limit (per user) -> authorize by role.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
