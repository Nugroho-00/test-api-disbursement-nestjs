import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';

interface ErrorBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/**
 * Translates every thrown error into a single, consistent JSON envelope and
 * makes sure unexpected failures never leak stack traces or crash the process.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();

    const { status, body } = this.normalize(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { err: exception, request_id: req.id },
        'Unhandled exception',
      );
    }

    res.status(status).json(body);
  }

  private normalize(exception: unknown): { status: number; body: ErrorBody } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      let message: string;
      let details: unknown;

      if (typeof response === 'string') {
        message = response;
      } else {
        const r = response as Record<string, unknown>;
        // class-validator returns message as string[]
        if (Array.isArray(r.message)) {
          message = 'Validation failed';
          details = r.message;
        } else {
          message = (r.message as string) ?? exception.message;
        }
        if (r.code) {
          return {
            status,
            body: {
              success: false,
              error: { code: String(r.code), message, details },
            },
          };
        }
      }

      return {
        status,
        body: {
          success: false,
          error: { code: this.codeFor(status), message, details },
        },
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.normalizePrisma(exception);
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: {
        success: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred',
        },
      },
    };
  }

  private normalizePrisma(
    e: Prisma.PrismaClientKnownRequestError,
  ): { status: number; body: ErrorBody } {
    switch (e.code) {
      case 'P2002':
        return {
          status: HttpStatus.CONFLICT,
          body: {
            success: false,
            error: { code: 'CONFLICT', message: 'Unique constraint violation' },
          },
        };
      case 'P2025':
        return {
          status: HttpStatus.NOT_FOUND,
          body: {
            success: false,
            error: { code: 'NOT_FOUND', message: 'Resource not found' },
          },
        };
      default:
        return {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          body: {
            success: false,
            error: { code: 'DATABASE_ERROR', message: 'Database error' },
          },
        };
    }
  }

  private codeFor(status: number): string {
    return (
      HttpStatus[status] ?? `HTTP_${status}`
    )
      .toString()
      .toUpperCase();
  }
}
