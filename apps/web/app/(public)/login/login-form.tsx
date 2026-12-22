'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { AuthCard } from '@/components/forms/auth-card';
import { Form, FormRootError, TextField } from '@/components/forms/form';
import { useDemoAccounts } from '@/components/shell/demo-banner';
import { Button } from '@/components/ui';
import { authApi } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/errors';
import { useApiForm } from '@/lib/forms';
import type { DemoAccount } from '@/lib/api/auth';
import { safeReturnTo } from '@/lib/utils';

const schema = z.object({ email: z.string().min(1, 'Enter your email').email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });

const groupOf = (a: DemoAccount): 'Leadership' | 'Operations' | 'Staff' => {
  const r = (a.role ?? a.roles?.join(', ') ?? '').toLowerCase().replace('asset manager', '');
  if (r.includes('super') || r.includes('manager')) return 'Leadership';
  if (r.trim() === '' || r === 'employee') return 'Staff';
  return 'Operations';
};
const GROUPS = ['Leadership', 'Operations', 'Staff'] as const;
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

export function LoginForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const demo = useDemoAccounts();
  const form = useApiForm(schema, { defaultValues: { email: '', password: '' } });
  const [quick, setQuick] = useState<string | null>(null);

  /** Same call for the form and for quick login. 401 carries one generic text for wrong email and wrong password; 423 and 429 carry their own (lockout, throttle). */
  async function signIn(v: { email: string; password: string }) {
    try {
      const r = await authApi.login({ ...v, returnTo });
      qc.clear();
      if (r.mustChangePassword) router.replace(`/first-login/password?returnTo=${encodeURIComponent(returnTo)}`);
      else router.replace(safeReturnTo(r.returnTo ?? returnTo));
    } catch (e) {
      if (e instanceof ApiError && !e.fields.length) {
        form.setError('root.server', { type: 'server', message: e.status === 401 ? 'Email or password is not right.' : e.message });
        return;
      }
      throw e;
    }
  }

  const accounts = demo.data ?? [];
  const showQuick = accounts.length > 0;

  return (
    <div className="flex w-full flex-col items-center justify-center gap-6 lg:flex-row lg:items-center lg:gap-10">
      <div className="w-full max-w-sm shrink-0">
        <AuthCard
          title="Sign in"
          description="Use your work email. Your admin made your account."
          footer={
            <Link href="/forgot-password" className="text-accent hover:underline">
              Forgot password?
            </Link>
          }
        >
          {params.get('reason') === 'expired' && (
            <p role="status" className="mb-3 rounded-control bg-info-bg p-2 text-[13px] text-info-fg">
              Your session ended. Sign in again to continue.
            </p>
          )}
          {params.get('reason') === 'demo-reset' && (
            <p role="status" className="mb-3 rounded-control bg-info-bg p-2 text-[13px] text-info-fg">
              Demo data was reset. Sign in again to continue.
            </p>
          )}
          <Form form={form} guardUnsaved={false} className="flex flex-col gap-3" onSubmit={signIn}>
            <FormRootError />
            <TextField name="email" label="Email" type="email" autoComplete="username" required />
            <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
            <Button type="submit" variant="primary" size="lg" loading={form.formState.isSubmitting && !quick}>
              Sign in
            </Button>
          </Form>
        </AuthCard>
      </div>
      {showQuick && (
        <section aria-label="Quick login" className="w-full max-w-2xl rounded-card border border-border bg-surface/80 p-5 shadow-[var(--shadow-float)] backdrop-blur-sm">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Quick login</h2>
              <p className="mt-0.5 text-[13px] text-fg-muted">Click a person to sign in as them. The password is filled in for you.</p>
            </div>
            <span className="shrink-0 rounded-control border border-warning-border bg-warning-bg px-2 py-0.5 font-mono text-[11px] text-warning-fg">demo only</span>
          </div>
          <div className="flex flex-col gap-4">
            {GROUPS.map((g) => {
              const list = accounts.filter((a) => groupOf(a) === g);
              if (list.length === 0) return null;
              return (
                <div key={g}>
                  <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{g}</h3>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {list.map((a) => (
                      <li key={a.email}>
                        <button
                          type="button"
                          disabled={quick !== null}
                          aria-busy={quick === a.email || undefined}
                          onClick={async () => {
                            setQuick(a.email);
                            form.setValue('email', a.email);
                            try {
                              await signIn({ email: a.email, password: a.password ?? '' });
                            } finally {
                              setQuick(null);
                            }
                          }}
                          className="press emboss hit-slop flex w-full items-center gap-2.5 rounded-card border border-border bg-surface px-2.5 py-2 text-left disabled:opacity-60"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-soft text-xs font-semibold text-accent">{initialsOf(a.name)}</span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium">{quick === a.email ? 'Signing in…' : a.name}</span>
                            <span className="block truncate font-mono text-[11px] text-fg-muted">{a.email}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
