import 'reflect-metadata';

// BigInt is used for monetary columns (Prisma maps `BigInt` to JS BigInt).
// Express' res.json -> JSON.stringify cannot serialize BigInt by default, so
// we expose a JSON representation. IDR amounts have no fractional part and stay
// well within Number.MAX_SAFE_INTEGER for realistic volumes.
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function () {
  return Number(this as unknown as bigint);
};

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  app.set('trust proxy', true);

  const prisma = app.get(PrismaService);
  await prisma.enableShutdownHooks(app);
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  const port = config.get<number>('app.port') ?? 3000;

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Disbursement API')
    .setDescription(
      [
        'REST API for creating and managing fund disbursements.',
        '',
        '## Authentication',
        '1. Call `POST /auth/login` with a seeded user (e.g. `admin` / `admin123`).',
        '2. Copy `data.access_token` from the response.',
        '3. Click **Authorize** (top-right) and paste the token. It is reused for every request.',
        '',
        '## Idempotency',
        'The create and batch endpoints accept an optional `Idempotency-Key`',
        'header (UUID v4). Re-sending the same key replays the original response',
        'instead of creating duplicates.',
      ].join('\n'),
    )
    .setVersion(config.get<string>('app.version') ?? '1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Paste the access_token returned by POST /auth/login',
      },
      'access-token',
    )
    .addTag('Auth', 'Login, token refresh, and logout')
    .addTag('Disbursements', 'Create, list, approve/reject, and delete disbursements')
    .addTag('Audit Logs', 'Read the audit trail (superadmin only)')
    .addTag('Health', 'Liveness and dependency checks')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs-json',
    yamlDocumentUrl: 'docs-yaml',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
    },
    customSiteTitle: 'Disbursement API Docs',
  });

  await app.listen(port);

  const logger = app.get(Logger);
  logger.log(`Disbursement API listening on port ${port}`);
  logger.log(`Swagger UI available at http://localhost:${port}/docs`);
}

void bootstrap();
