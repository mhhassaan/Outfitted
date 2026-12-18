import { api } from './client';
import type { AuthUser, Me, Permission } from './types';

export interface LoginResult {
  user: AuthUser;
  permissions: Permission[];
  mustChangePassword: boolean;
  returnTo?: string;
}

export interface DemoAccount {
  email: string;
  name: string;
  role?: string;
  roles?: string[];
  password?: string;
}

export const authApi = {
  login: (body: { email: string; password: string; returnTo?: string }) => api.post<LoginResult>('/auth/login', body, { noAuthRedirect: true }),
  logout: () => api.post('/auth/logout', undefined, { noAuthRedirect: true }),
  me: (signal?: AbortSignal) => api.get<Me>('/auth/me', undefined, { signal }),
  forgotPassword: (email: string) => api.post<{ message: string }>('/auth/forgot-password', { email }, { noAuthRedirect: true }),
  resetPassword: (body: { token: string; newPassword: string }) => api.post('/auth/reset-password', body, { noAuthRedirect: true }),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post('/auth/change-password', body),
  listSessions: () => api.get<{ id: string; createdAt: string; lastActivityAt: string; ip: string | null; userAgent: string | null; current?: boolean }[]>('/auth/sessions'),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`),
  revokeOtherSessions: () => api.post('/auth/sessions/revoke-others'),
  /** Answers only when the API runs with DEMO_MODE outside production (UI-023); a 404 or any failure means "no demo". Shape: `{password, accounts: [{name, email, role}]}`. */
  async demoAccounts(): Promise<DemoAccount[] | null> {
    try {
      const r = await api.get<{ password?: string; accounts?: DemoAccount[] }>('/auth/demo-accounts', undefined, { noAuthRedirect: true });
      return r?.accounts ? r.accounts.map((a) => ({ ...a, password: a.password ?? r.password })) : null;
    } catch {
      return null;
    }
  },
};
