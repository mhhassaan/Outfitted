import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Inject, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from './api-error';
import { ERROR_STATUS, ErrorCode } from './error-codes';
import { mapDbError } from './map-db-error';
import { RequestContext } from './request-context.service';

interface Rendered {
  error: ApiError;
  alert?: string;
}

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'FILE_TOO_LARGE',
  415: 'FILE_TYPE_NOT_ALLOWED',
  422: 'BUSINESS_RULE',
  423: 'ACCOUNT_LOCKED',
  429: 'RATE_LIMITED',
  503: 'UNAVAILABLE',
};

/**
 * Global exception filter. Every error leaves as
 * `{ statusCode, code, message, details }` with `details.requestId` (SRS 5.2.1 Error shape, Request id).
 * Database errors go through mapDbError (4.6.14). Unknown errors are logged and answered as 500
 * INTERNAL_ERROR without internals. Refused attempts write their DENIED audit row here, after the
 * business transaction has rolled back (FR-AUD-017).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  constructor(
    private readonly audit: AuditService,
    private readonly ctx: RequestContext,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    if (host.getType() !== 'http') throw exception;
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const { error, alert } = this.render(exception);
    const requestId = this.ctx.meta.requestId ?? (res.getHeader('x-request-id') as string | undefined) ?? null;

    if (error.getStatus() >= 500) {
      const err = exception as Error;
      this.logger.error(`${req.method} ${req.originalUrl.split('?')[0]} -> ${error.code} [${requestId}] ${err?.message ?? ''}`, err?.stack);
    }
    if (alert) this.logger.error(`ALERT ${alert} [${requestId}]`);

    await this.writeDenied(error, req);

    for (const [k, v] of Object.entries(error.headers)) res.setHeader(k, v);
    if (requestId) res.setHeader('x-request-id', requestId);
    const body = {
      statusCode: error.getStatus(),
      code: error.code,
      message: error.message,
      details: { ...publicDetails(error), ...(requestId ? { requestId } : {}) },
    };
    res.status(body.statusCode).json(body);
  }

  private render(exception: unknown): Rendered {
    if (exception instanceof ApiError) return { error: exception };

    if (isDbError(exception)) {
      const mapped = mapDbError(exception, (name) => this.logger.error(`unmapped database constraint: ${name ?? '(none)'}: ${(exception as Error).message}`));
      return { error: mapped.error, alert: mapped.alert };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'BUSINESS_RULE');
      const response = exception.getResponse();
      const raw = typeof response === 'string' ? response : (response as { message?: unknown }).message;
      const message = Array.isArray(raw) ? raw.join('; ') : typeof raw === 'string' ? raw : exception.message;
      const malformed = status === 400 && /in JSON at position|Unexpected token|is not valid JSON|Unexpected end of JSON/i.test(message);
      return { error: new ApiError(code, status >= 500 ? 'Unexpected error' : malformed ? 'Malformed JSON body' : message) };
    }

    // body-parser and other http-errors style exceptions
    const e = exception as { status?: number; statusCode?: number; expose?: boolean; type?: string; message?: string };
    const status = e?.status ?? e?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500 && e.expose) {
      const code: ErrorCode = e.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : (STATUS_TO_CODE[status] ?? 'VALIDATION_FAILED');
      return { error: new ApiError(code, e.type === 'entity.parse.failed' || exception instanceof SyntaxError ? 'Malformed JSON body' : (e.message ?? 'Bad request')) };
    }

    return { error: ApiError.internal() };
  }

  private async writeDenied(error: ApiError, req: Request): Promise<void> {
    try {
      if (error.denied) {
        await this.audit.recordDenied({
          action: error.denied.action,
          entityType: error.denied.entityType,
          entityId: error.denied.entityId ?? null,
          errorCode: error.code,
          input: error.denied.input,
        });
      } else if (error.code === 'FORBIDDEN') {
        await this.audit.recordDenied({
          action: 'access',
          entityType: 'route',
          errorCode: error.code,
          input: { method: req.method, path: req.originalUrl.split('?')[0].slice(0, 200), ...pick(error.details, ['required', 'reason']) },
        });
      }
    } catch (e) {
      this.logger.error(`denied audit row failed: ${(e as Error).message}`);
    }
  }
}

/** A 403 names no permission codes to the caller; the codes stay in the `access.denied` audit row (US-ALL-02). */
function publicDetails(error: ApiError): Record<string, unknown> {
  if (error.code !== 'FORBIDDEN') return error.details;
  const { required: _required, ...rest } = error.details;
  return rest;
}

function pick(o: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
}

function isDbError(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError || e instanceof Prisma.PrismaClientUnknownRequestError || e instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  const err = e as { message?: string; code?: string };
  return /constraint "[a-z0-9_]+"|lock timeout|Transaction API error|Transaction already closed/.test(err?.message ?? '');
}

export { ERROR_STATUS };
