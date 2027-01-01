import { ApiError } from './errors';

/** The API serves every route under this prefix. */
export const API_PREFIX = '/api/v1';

/** Removes trailing slashes. If the address has no path (only host and port), adds the API prefix. */
export function normalizeApiUrl(raw: string | undefined): string {
  const url = (raw?.trim() || `http://localhost:3001${API_PREFIX}`).replace(/\/+$/, '');
  return /^https?:\/\/[^/]+$/i.test(url) ? `${url}${API_PREFIX}` : url;
}

export const API_URL = normalizeApiUrl(process.env.NEXT_PUBLIC_API_URL);

export type QueryValue = string | number | boolean | null | undefined | (string | number)[];
export type QueryParams = Record<string, QueryValue>;

/** Builds `?a=1&filter[status]=A,B`. Empty values and empty arrays are left out. Array values are comma-joined (API filter format). */
export function toQueryString(params?: QueryParams): string {
  if (!params) return '';
  const sp: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    const value = Array.isArray(v) ? v.join(',') : String(v);
    sp.push(`${encodeURIComponent(k).replace(/%5B/g, '[').replace(/%5D/g, ']')}=${encodeURIComponent(value).replace(/%2C/g, ',')}`);
  }
  return sp.length ? `?${sp.join('&')}` : '';
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: QueryParams;
  body?: unknown;
  signal?: AbortSignal;
  /** Do not try refresh or redirect on 401 (login, refresh and similar calls). */
  noAuthRedirect?: boolean;
  /** Extra headers, for example Idempotency-Key. */
  headers?: Record<string, string>;
}

let refreshing: Promise<boolean> | null = null;

/** Single-flight refresh (UI-020): parallel 401s share one POST /auth/refresh. */
function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      setTimeout(() => (refreshing = null), 0);
    });
  return refreshing;
}

function currentPath(): string {
  return typeof window === 'undefined' ? '/dashboard' : window.location.pathname + window.location.search;
}

export function redirectToLogin(reason?: 'expired'): void {
  if (typeof window === 'undefined') return;
  const here = window.location.pathname;
  if (here.startsWith('/login')) return;
  const q = new URLSearchParams({ returnTo: currentPath() });
  if (reason) q.set('reason', reason);
  window.location.assign(`/login?${q.toString()}`);
}

function redirectToFirstLogin(): void {
  if (typeof window === 'undefined' || window.location.pathname.startsWith('/first-login')) return;
  window.location.assign(`/first-login/password?${new URLSearchParams({ returnTo: currentPath() })}`);
}

async function parseError(res: Response): Promise<ApiError> {
  const requestId = res.headers.get('x-request-id');
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const b = (body && typeof body === 'object' ? body : {}) as { code?: string; message?: string | string[]; details?: Record<string, unknown> };
  const forbidden = res.status === 403 && (b.code === 'FORBIDDEN' || !b.code);
  // A category limit names the category and the role, so say who can do it. Other refusals stay general (no permission codes).
  const limit = forbidden && typeof b.details?.category === 'string' && typeof b.details?.managedBy === 'string' ? (b.details as { category: string; managedBy: string }) : null;
  const message = limit
    ? `${limit.category} items are handled by the ${limit.managedBy.toLowerCase().replace(/_/g, ' ')} role. Ask someone with that role.`
    : forbidden
      ? 'You do not have access. Ask your admin.'
      : Array.isArray(b.message)
        ? b.message.join(', ')
        : (b.message ?? res.statusText ?? 'Request failed');
  return new ApiError(res.status, b.code ?? (res.status === 401 ? 'UNAUTHENTICATED' : 'UNKNOWN'), message, b.details ?? {}, requestId);
}

async function send(path: string, opts: RequestOptions): Promise<Response> {
  const hasBody = opts.body !== undefined && !(opts.body instanceof FormData);
  try {
    return await fetch(`${API_URL}${path}${toQueryString(opts.query)}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      signal: opts.signal,
      headers: { Accept: 'application/json', ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...opts.headers },
      body: opts.body === undefined ? undefined : opts.body instanceof FormData ? opts.body : JSON.stringify(opts.body),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }
}

/** Typed JSON request with credentials, error parsing, 401 refresh-and-retry and the password-change redirect. */
export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  let res = await send(path, opts);
  if (res.status === 401 && !opts.noAuthRedirect) {
    if (await refreshSession()) res = await send(path, opts);
    if (res.status === 401) {
      redirectToLogin('expired');
      throw await parseError(res);
    }
  }
  if (!res.ok) {
    const err = await parseError(res);
    if (err.code === 'PASSWORD_CHANGE_REQUIRED' && !opts.noAuthRedirect) redirectToFirstLogin();
    throw err;
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** For binary downloads (CSV, PDF). Returns the Response after the same auth handling. */
export async function download(path: string, opts: RequestOptions = {}): Promise<Blob> {
  let res = await send(path, opts);
  if (res.status === 401 && !opts.noAuthRedirect) {
    if (await refreshSession()) res = await send(path, opts);
    if (res.status === 401) {
      redirectToLogin('expired');
      throw await parseError(res);
    }
  }
  if (!res.ok) throw await parseError(res);
  return res.blob();
}

export const api = {
  get: <T>(path: string, query?: QueryParams, o: RequestOptions = {}) => request<T>(path, { ...o, method: 'GET', query }),
  post: <T = void>(path: string, body?: unknown, o: RequestOptions = {}) => request<T>(path, { ...o, method: 'POST', body: body ?? {} }),
  put: <T = void>(path: string, body?: unknown, o: RequestOptions = {}) => request<T>(path, { ...o, method: 'PUT', body }),
  patch: <T = void>(path: string, body?: unknown, o: RequestOptions = {}) => request<T>(path, { ...o, method: 'PATCH', body }),
  delete: <T = void>(path: string, o: RequestOptions = {}) => request<T>(path, { ...o, method: 'DELETE' }),
};
