import { z } from 'zod';

/** Pieces shared by the asset schemas. Rules mirror apps/api/src/assets/assets.dto.ts. */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/;
export const SERIAL_RE = /^[A-Za-z0-9\-/]{1,80}$/;

export const optionalText = (max: number, message = `At most ${max} characters`) => z.string().max(max, message).optional();
export const optionalDate = z.string().regex(DATE_RE, 'Use a date').or(z.literal('')).optional();
export const optionalMoney = z.string().regex(MONEY_RE, 'Use digits with up to two decimals, for example 125000.00').or(z.literal('')).optional();
export const reason = (max = 1000) => z.string().trim().min(10, 'Give a reason of at least 10 characters').max(max, `At most ${max} characters`);
export const requiredId = (message: string) => z.string().min(1, message);

/** '' to undefined so the API sees only what the user filled in. */
export function clean<T extends Record<string, unknown>>(o: T): { [K in keyof T]?: Exclude<T[K], ''> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null)) as never;
}

export const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
