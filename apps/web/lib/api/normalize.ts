import type { Page } from './types';

/** The Phase 3 endpoints return Prisma-shaped rows. These helpers read them defensively so a flat or nested shape both work. */
export type Rec = Record<string, unknown>;

export const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
export const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v));
export const text = (v: unknown, fallback = ''): string => str(v) ?? fallback;
export const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
};
export const numOrNull = (v: unknown): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const bool = (v: unknown): boolean => v === true || v === 'true';
export const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : []);

export interface RefLite {
  id: string;
  name: string;
}

/** `{ requester: {id, name} }`, `{ requesterId, requesterName }` or `{ requesterId }` all give a ref. */
export function refOf(o: Rec, key: string, ...nameKeys: string[]): RefLite | null {
  const nested = o[key];
  if (nested && typeof nested === 'object') {
    const n = nested as Rec;
    const id = str(n.id);
    if (id) return { id, name: text(n.name ?? n.fullName ?? n.label ?? n.title ?? n.code, id) };
  }
  const id = str(o[`${key}Id`]);
  if (!id) return null;
  const flat = [`${key}Name`, ...nameKeys].map((k) => str(o[k])).find(Boolean);
  return { id, name: flat ?? id };
}

/** Accepts `Page<T>`, a bare array or `{ data: [] }` and always returns a `Page`. */
export function toPage<T>(raw: unknown, map: (r: Rec) => T): Page<T> {
  if (Array.isArray(raw)) return { items: raw.map((r) => map(rec(r))), total: raw.length, page: 1, pageSize: raw.length || 1 };
  const o = rec(raw);
  const list = Array.isArray(o.items) ? o.items : Array.isArray(o.data) ? o.data : [];
  return { items: list.map((r) => map(rec(r))), total: num(o.total, list.length), page: num(o.page, 1), pageSize: num(o.pageSize, list.length || 25) };
}
