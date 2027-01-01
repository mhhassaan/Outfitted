import { HttpException } from '@nestjs/common';
import { ERROR_STATUS, ErrorCode } from './error-codes';
import { plainServiceMessage } from './plain-message';

/** Describes the DENIED audit row the exception filter writes after the business transaction rolled back. */
export interface DeniedAuditHint {
  /** Catalogue action ending in `.denied`, for example `stock.issue.denied`. */
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Refused input without secrets. The error code is added as `after.errorCode`. */
  input?: Record<string, unknown>;
}

/**
 * The one exception type services throw. The global filter renders it as
 * `{ statusCode, code, message, details }` (SRS 5.2.1 "Error shape").
 */
export class ApiError extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details: Record<string, unknown> = {},
    public readonly denied?: DeniedAuditHint,
    public readonly headers: Record<string, string> = {},
  ) {
    super({ statusCode: ERROR_STATUS[code], code, message, details }, ERROR_STATUS[code]);
  }

  /** Marks the refusal so the filter writes a `.denied` audit row once the transaction has rolled back. */
  withDenied(hint: DeniedAuditHint): ApiError {
    return new ApiError(this.code, this.message, this.details, hint, this.headers);
  }

  static validation(fields: { field: string; message: string }[], message = 'Validation failed'): ApiError {
    return new ApiError('VALIDATION_FAILED', message, { fields: fields.map((f) => ({ ...f, message: plainServiceMessage(f.field, f.message) })) });
  }
  static notFound(what = 'Record', details: Record<string, unknown> = {}): ApiError {
    return new ApiError('NOT_FOUND', `${what} not found`, details);
  }
  static forbidden(message = 'Forbidden', details: Record<string, unknown> = {}): ApiError {
    return new ApiError('FORBIDDEN', message, details);
  }
  static unauthenticated(message = 'Authentication required'): ApiError {
    return new ApiError('UNAUTHENTICATED', message);
  }
  static conflict(message: string, details: Record<string, unknown> = {}): ApiError {
    return new ApiError('CONFLICT', message, details);
  }
  static businessRule(rule: string, message: string, details: Record<string, unknown> = {}): ApiError {
    return new ApiError('BUSINESS_RULE', message, { rule, ...details });
  }
  static internal(message = 'Unexpected error'): ApiError {
    return new ApiError('INTERNAL_ERROR', message);
  }
  /** 503 SERVICE_BUSY with Retry-After: 2 (FR-AUD-039). */
  static busy(message = 'The service is busy, retry shortly'): ApiError {
    return new ApiError('SERVICE_BUSY', message, {}, undefined, { 'Retry-After': '2' });
  }
}
