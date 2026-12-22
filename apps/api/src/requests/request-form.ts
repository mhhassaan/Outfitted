import { ApiError } from '../common/api-error';

export interface FormField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'boolean';
  options?: string[];
  required?: boolean;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The stored `formSchema` of a request type as typed fields; anything malformed is skipped (the type editor validates on save). */
export function formFieldsOf(schema: unknown): FormField[] {
  if (!Array.isArray(schema)) return [];
  return schema.filter((f): f is FormField => !!f && typeof f === 'object' && typeof f.key === 'string' && typeof f.type === 'string');
}

/**
 * Check the answers of a request against the questions of its type (FR-CFG request types). Only the schema's keys are kept.
 * A draft may leave required questions empty (`requireAll` false); submitting may not. Throws a 400 with one entry per
 * problem, field `formData.<key>`.
 */
export function cleanFormData(schema: unknown, data: Record<string, unknown> | undefined, requireAll: boolean): Record<string, unknown> {
  const fields = formFieldsOf(schema);
  const input = data ?? {};
  const out: Record<string, unknown> = {};
  const problems: { field: string; message: string }[] = [];
  for (const f of fields) {
    const field = `formData.${f.key}`;
    const raw = input[f.key];
    const empty = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
    if (empty) {
      if (f.required && requireAll && f.type !== 'boolean') problems.push({ field, message: `${f.label} is required` });
      continue;
    }
    switch (f.type) {
      case 'text':
      case 'textarea': {
        if (typeof raw !== 'string') problems.push({ field, message: `${f.label} must be text` });
        else if (raw.length > (f.type === 'text' ? 200 : 2000)) problems.push({ field, message: `${f.label} is too long` });
        else out[f.key] = raw.trim();
        break;
      }
      case 'number': {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
        if (!Number.isFinite(n)) problems.push({ field, message: `${f.label} must be a number` });
        else out[f.key] = n;
        break;
      }
      case 'date': {
        if (typeof raw !== 'string' || !DATE.test(raw) || Number.isNaN(Date.parse(raw))) problems.push({ field, message: `${f.label} must be a date (YYYY-MM-DD)` });
        else out[f.key] = raw;
        break;
      }
      case 'select': {
        if (typeof raw !== 'string' || !(f.options ?? []).includes(raw)) problems.push({ field, message: `${f.label} must be one of the listed options` });
        else out[f.key] = raw;
        break;
      }
      case 'boolean': {
        if (typeof raw !== 'boolean') problems.push({ field, message: `${f.label} must be yes or no` });
        else out[f.key] = raw;
        break;
      }
    }
  }
  if (problems.length) throw ApiError.validation(problems);
  return out;
}

/** A submitted request must have answered every required question (checked again at submit, drafts may be partial). */
export function assertFormComplete(schema: unknown, data: unknown): void {
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  cleanFormData(schema, record, true);
}
