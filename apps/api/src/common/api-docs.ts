import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';

const TEXT: Record<number, [string, string]> = {
  400: ['VALIDATION_FAILED', 'Validation failed'],
  401: ['UNAUTHENTICATED', 'Not signed in, or credentials invalid'],
  403: ['FORBIDDEN', 'Missing permission, origin not allowed, or PASSWORD_CHANGE_REQUIRED'],
  404: ['NOT_FOUND', 'Record not found (or outside the caller scope)'],
  409: ['CONFLICT', 'Conflicts with current state'],
  422: ['BUSINESS_RULE', 'A business rule refused the request'],
  423: ['ACCOUNT_LOCKED', 'Account locked'],
  429: ['RATE_LIMITED', 'Too many attempts; see Retry-After'],
};

/** Documents the standard error shape `{ statusCode, code, message, details }` for the given statuses. */
export const ApiErrorResponses = (...statuses: number[]) =>
  applyDecorators(...statuses.map((s) => ApiResponse({ status: s, description: `${TEXT[s]?.[0] ?? 'ERROR'}: ${TEXT[s]?.[1] ?? ''}` })));
