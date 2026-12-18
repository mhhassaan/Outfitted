export interface FieldIssue {
  field: string;
  message: string;
}

/** Error body of the API: `{ statusCode, code, message, details }` (SRS 5.2.1). */
export class ApiError extends Error {
  readonly name = 'ApiError';
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
    public readonly requestId: string | null = null,
  ) {
    super(message);
  }

  get fields(): FieldIssue[] {
    const f = this.details.fields;
    if (!Array.isArray(f)) return [];
    return f.filter((x): x is FieldIssue => !!x && typeof x === 'object' && typeof (x as FieldIssue).field === 'string' && typeof (x as FieldIssue).message === 'string');
  }

  get isNetwork(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
  get isConflict(): boolean {
    return this.code === 'CONFLICT';
  }
  get retryAfterSeconds(): number | null {
    const v = this.details.retryAfterSeconds;
    return typeof v === 'number' ? v : null;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}
