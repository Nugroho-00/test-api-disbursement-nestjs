import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';

/**
 * The pino dynamic module is captured once and both imported and re-exported by
 * the global AppLoggerModule below, so the `Logger` / `PinoLogger` providers are
 * resolvable in every feature module (workers, services, guards) without each
 * module re-configuring pino.
 */
const pinoModule = PinoLoggerModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const isProd = config.get<string>('app.nodeEnv') === 'production';
    return {
      pinoHttp: {
        level: config.get<string>('app.logLevel') ?? 'info',
        genReqId: (req: IncomingMessage, res: ServerResponse) => {
          const existing = req.headers['x-request-id'];
          const id =
            (Array.isArray(existing) ? existing[0] : existing) || randomUUID();
          res.setHeader('X-Request-ID', id);
          return id;
        },
        customProps: (req: IncomingMessage & { user?: { username?: string } }) => ({
          user: req.user?.username,
        }),
        // Rename pino defaults to the field names required by the spec.
        messageKey: 'message',
        customLogLevel: (_req, res, err) => {
          if (res.statusCode >= 500 || err) return 'error';
          if (res.statusCode >= 400) return 'warn';
          return 'info';
        },
        customSuccessMessage: (req) =>
          `${(req as IncomingMessage).method} ${(req as IncomingMessage).url}`,
        customReceivedMessage: undefined,
        serializers: {
          req(req) {
            return {
              request_id: req.id,
              method: req.method,
              path: req.url,
              ip: req.remoteAddress,
            };
          },
          res(res) {
            return { status_code: res.statusCode };
          },
        },
        timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
        formatters: {
          level: (label) => ({ level: label }),
        },
        transport: isProd
          ? undefined
          : {
              target: 'pino-pretty',
              options: { singleLine: true, colorize: true },
            },
        autoLogging: true,
      },
    };
  },
});

/**
 * Structured JSON logging via pino.
 *
 * - A `request_id` is taken from the inbound `X-Request-ID` header or generated
 *   per request, exposed back on the response header, and automatically
 *   attached to every log line produced during that request (service and
 *   repository layers included) because nestjs-pino stores the request-scoped
 *   logger in AsyncLocalStorage.
 */
@Global()
@Module({
  imports: [pinoModule],
  exports: [pinoModule],
})
export class AppLoggerModule {}
