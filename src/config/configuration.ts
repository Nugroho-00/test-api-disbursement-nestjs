import { buildDatabaseUrl } from './database-url';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  version: string;
  logLevel: string;
}

export interface JwtConfig {
  accessSecret: string;
  refreshSecret: string;
  accessTtl: string;
  refreshTtl: string;
}

export interface RedisConfig {
  host: string;
  port: number;
  password?: string;
}

export interface RateLimitConfig {
  default: number;
  disbursementCreate: number;
  disbursementBatch: number;
}

export interface BankConfig {
  minLatencyMs: number;
  maxLatencyMs: number;
  failureRate: number;
  maxRetries: number;
  backoffBaseMs: number;
}

export interface Configuration {
  app: AppConfig;
  databaseUrl: string;
  jwt: JwtConfig;
  redis: RedisConfig;
  rateLimit: RateLimitConfig;
  bank: BankConfig;
  idempotencyTtlHours: number;
  queueDriver: 'bullmq' | 'memory';
}

export default (): Configuration => ({
  app: {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: parseInt(process.env.PORT ?? '3000', 10),
    version: process.env.APP_VERSION ?? '1.0.0',
    logLevel: process.env.LOG_LEVEL ?? 'info',
  },
  databaseUrl: buildDatabaseUrl(),
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET ?? 'change-me-access-secret',
    refreshSecret: process.env.JWT_REFRESH_SECRET ?? 'change-me-refresh-secret',
    accessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
    refreshTtl: process.env.JWT_REFRESH_TTL ?? '7d',
  },
  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  rateLimit: {
    default: parseInt(process.env.RATE_LIMIT_DEFAULT ?? '120', 10),
    disbursementCreate: parseInt(process.env.RATE_LIMIT_DISBURSEMENT_CREATE ?? '30', 10),
    disbursementBatch: parseInt(process.env.RATE_LIMIT_DISBURSEMENT_BATCH ?? '5', 10),
  },
  bank: {
    minLatencyMs: parseInt(process.env.BANK_MIN_LATENCY_MS ?? '3000', 10),
    maxLatencyMs: parseInt(process.env.BANK_MAX_LATENCY_MS ?? '8000', 10),
    failureRate: parseFloat(process.env.BANK_FAILURE_RATE ?? '0.1'),
    maxRetries: parseInt(process.env.WORKER_MAX_RETRIES ?? '3', 10),
    backoffBaseMs: parseInt(process.env.WORKER_BACKOFF_BASE_MS ?? '1000', 10),
  },
  idempotencyTtlHours: parseInt(process.env.IDEMPOTENCY_TTL_HOURS ?? '24', 10),
  queueDriver: (process.env.QUEUE_DRIVER as 'bullmq' | 'memory') ?? 'bullmq',
});
