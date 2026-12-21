'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { z } from 'zod';
import { AuthCard } from '@/components/forms/auth-card';
import { Form, FormRootError, TextField } from '@/components/forms/form';
import { useDemoAccounts } from '@/components/shell/demo-banner';
import { Button } from '@/components/ui';
import { authApi } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/errors';
import { useApiForm } from '@/lib/forms';
import { safeReturnTo } from '@/lib/utils';

const schema = z.object({ email: z.string().min(1, 'Enter your email').email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });

export function LoginForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const demo = useDemoAccounts();
  const form = useApiForm(schema, { defaultValues: { email: '', password: '' } });

  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <AuthCard
        title="Sign in"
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
        <Form
          form={form}
          guardUnsaved={false}
          className="flex flex-col gap-3"
          onSubmit={async (v) => {
            try {
              const r = await authApi.login({ ...v, returnTo });
              qc.clear();
              if (r.mustChangePassword) router.replace(`/first-login/password?returnTo=${encodeURIComponent(returnTo)}`);
              else router.replace(safeReturnTo(r.returnTo ?? returnTo));
            } catch (e) {
              // 401 carries one generic text for wrong email and wrong password; 423 and 429 carry their own (lockout, throttle).
              if (e instanceof ApiError && !e.fields.length) {
                form.setError('root.server', { type: 'server', message: e.status === 401 ? 'Email or password is not right.' : e.message });
                return;
              }
              throw e;
            }
          }}
        >
          <FormRootError />
          <TextField name="email" label="Email" type="email" autoComplete="username" required />
          <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
          <Button type="submit" variant="primary" size="lg" loading={form.formState.isSubmitting}>
            Sign in
          </Button>
        </Form>
      </AuthCard>
      {demo.data && demo.data.length > 0 && (
        <section aria-label="Demo accounts" className="rounded-card border border-border bg-surface p-3">
          <h2 className="mb-2 text-xs font-semibold text-fg-muted">Demo accounts</h2>
          <ul className="grid max-h-48 gap-0.5 overflow-y-auto">
            {demo.data.map((a) => (
              <li key={a.email}>
                <button
                  type="button"
                  onClick={() => {
                    form.setValue('email', a.email, { shouldDirty: true });
                    if (a.password) form.setValue('password', a.password, { shouldDirty: true });
                    form.setFocus('password');
                  }}
                  className="flex w-full items-baseline justify-between gap-2 rounded-control px-2 py-1 text-left text-[13px] hover:bg-surface-2"
                >
                  <span className="truncate">{a.name}</span>
                  <span className="shrink-0 text-xs text-fg-subtle">{a.role ?? a.roles?.join(', ')}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
