import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DISBURSEMENT_QUEUE,
  DisbursementQueue,
} from '../worker/queue/disbursement-queue.interface';

interface CheckResult {
  status: 'ok' | 'down';
  latency_ms?: number;
  pending_jobs?: number;
  error?: string;
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  version: string;
  checks: {
    database: CheckResult;
    worker_queue: CheckResult;
  };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DISBURSEMENT_QUEUE) private readonly queue: DisbursementQueue,
    private readonly config: ConfigService,
  ) {}

  async check(): Promise<HealthReport> {
    const [database, worker] = await Promise.all([
      this.checkDatabase(),
      this.checkQueue(),
    ]);

    const status =
      database.status === 'ok' && worker.status === 'ok' ? 'ok' : 'degraded';

    return {
      status,
      version: this.config.get<string>('app.version') ?? '1.0.0',
      checks: { database, worker_queue: worker },
    };
  }

  private async checkDatabase(): Promise<CheckResult> {
    const started = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', latency_ms: Date.now() - started };
    } catch (e) {
      return {
        status: 'down',
        error: e instanceof Error ? e.message : 'database unreachable',
      };
    }
  }

  private async checkQueue(): Promise<CheckResult> {
    try {
      const healthy = await this.queue.isHealthy();
      const pending = await this.queue.getPendingCount();
      return healthy
        ? { status: 'ok', pending_jobs: pending }
        : { status: 'down', error: 'queue backend unreachable' };
    } catch (e) {
      return {
        status: 'down',
        error: e instanceof Error ? e.message : 'queue unreachable',
      };
    }
  }
}
