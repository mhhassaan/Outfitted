'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { AuthBackdrop } from '@/components/brand/auth-backdrop';
import { Logo } from '@/components/brand/logo';
import { AuthCard } from '@/components/forms/auth-card';
import { Form, FormRootError, TextField } from '@/components/forms/form';
import { useDemoAccounts } from '@/components/shell/demo-banner';
import { Button } from '@/components/ui';
import { authApi, type DemoAccount } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/errors';
import { startAuthTransition, useAuthTransition } from '@/lib/auth-transition';
import { useApiForm } from '@/lib/forms';
import { cn, safeReturnTo } from '@/lib/utils';

const schema = z.object({ email: z.string().min(1, 'Enter your email').email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });

/** One card for each role the demo shows. Other seeded users are left out. Order is the order on screen. */
const QUICK_LOGIN: { group: string; emails: string[] }[] = [
  { group: 'Leadership', emails: ['ceo', 'cto', 'finance.head', 'admin.head'] },
  { group: 'Operations', emails: ['hr', 'it', 'store', 'sysadmin'] },
  { group: 'Staff', emails: ['lead', 'employee', 'designer', 'sales', 'mover'] },
].map((g) => ({ group: g.group, emails: g.emails.map((e) => `${e}@outfitted.demo`) }));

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
  const [quick, setQuick] = useState<DemoAccount | null>(null);
  const redirecting = useAuthTransition().kind === 'in';

  /** Same call for the form and for quick login. 401 carries one generic text for wrong email and wrong password; 423 and 429 carry their own (lockout, throttle). */
  async function signIn(v: { email: string; password: string }): Promise<boolean> {
    try {
      const r = await authApi.login({ ...v, returnTo });
      qc.clear();
      startAuthTransition('in'); // branded screen until the next page is in place
      if (r.mustChangePassword) router.replace(`/first-login/password?returnTo=${encodeURIComponent(returnTo)}`);
      else router.replace(safeReturnTo(r.returnTo ?? returnTo));
      return true;
    } catch (e) {
      if (e instanceof ApiError && !e.fields.length) {
        form.setError('root.server', { type: 'server', message: e.status === 401 ? 'Email or password is not right.' : e.message });
        return false;
      }
      throw e;
    }
  }

  const byEmail = new Map((demo.data ?? []).map((a) => [a.email.toLowerCase(), a]));
  const groups = QUICK_LOGIN.map((g) => ({ group: g.group, accounts: g.emails.map((e) => byEmail.get(e)).filter((a): a is DemoAccount => !!a) })).filter((g) => g.accounts.length > 0);

  const notices = (
    <>
      {params.get('reason') === 'expired' && (
        <p role="status" className="rounded-control bg-info-bg p-2 text-[13px] text-info-fg">
          Your session ended. Sign in again to continue.
        </p>
      )}
      {params.get('reason') === 'demo-reset' && (
        <p role="status" className="rounded-control bg-info-bg p-2 text-[13px] text-info-fg">
          Demo data was reset. Sign in again to continue.
        </p>
      )}
    </>
  );

  const fields = (
    <Form form={form} guardUnsaved={false} className="flex flex-col gap-4" onSubmit={signIn}>
      <FormRootError />
      <TextField name="email" label="Email" type="email" autoComplete="username" required />
      <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
      <Button type="submit" variant="primary" size="lg" loading={(form.formState.isSubmitting || redirecting) && !quick}>
        Sign in
      </Button>
    </Form>
  );

  // Without demo accounts (production) the page is one centred card.
  if (groups.length === 0) {
    return (
      <AuthCard
        title="Sign in"
        description="Use your work email. Your admin made your account."
        footer={
          <Link href="/forgot-password" className="text-accent hover:underline">
            Forgot password?
          </Link>
        }
      >
        <div className="mb-3 flex flex-col gap-2 empty:hidden">{notices}</div>
        {fields}
      </AuthCard>
    );
  }

  return (
    <div className="fixed inset-0 z-20 isolate overflow-y-auto bg-bg">
      <AuthBackdrop />
      <div className="grid min-h-full lg:grid-cols-[minmax(24rem,2fr)_3fr]">
        <div className="flex flex-col justify-center px-6 py-10 sm:px-14">
          <div className="mx-auto w-full max-w-sm">
            <Logo className="mb-9" />
            <h1 className="text-[26px] font-semibold tracking-tight">Sign in</h1>
            <p className="mt-1.5 mb-6 text-sm text-fg-muted">Office inventory, one record for everything.</p>
            <div className="mb-4 flex flex-col gap-2 empty:hidden">{notices}</div>
            {fields}
            <Link href="/forgot-password" className="mt-4 inline-block text-[13px] text-accent underline underline-offset-2 hover:text-accent-hover">
              Forgot password?
            </Link>
          </div>
        </div>

        <section aria-label="Quick login" className="flex flex-col justify-center border-border bg-surface/65 px-6 py-10 backdrop-blur-[2px] sm:px-12 lg:border-l">
          <div className="mx-auto w-full max-w-3xl">
            <h2 className="text-base font-semibold">Quick login</h2>
            <p className="mt-0.5 mb-6 text-[13px] text-fg-muted">Click a card to sign in as that person. Password is filled for you.</p>
            <div className="flex flex-col gap-5">
              {groups.map((g) => (
                <div key={g.group}>
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">{g.group}</h3>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {g.accounts.map((a) => (
                      <li key={a.email}>
                        <button
                          type="button"
                          disabled={quick !== null || redirecting}
                          aria-busy={quick?.email === a.email || undefined}
                          onClick={async () => {
                            setQuick(a);
                            form.setValue('email', a.email);
                            let ok = false;
                            try {
                              ok = await signIn({ email: a.email, password: a.password ?? '' });
                            } finally {
                              if (!ok) setQuick(null); // on success the card keeps its spinner until the page changes
                            }
                          }}
                          className={cn(
                            'press emboss hit-slop flex h-[3.25rem] w-full items-center gap-3 rounded-card border border-border bg-surface px-3 text-left disabled:opacity-60',
                            quick?.email === a.email && 'border-accent',
                          )}
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-soft text-xs font-semibold text-accent">
                            {quick?.email === a.email ? <Loader2 className="size-4 animate-spin" aria-hidden /> : initialsOf(a.name)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium">{a.name}</span>
                            <span className="block truncate font-mono text-[11px] text-fg-muted">{a.email}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p role="status" className="mt-5 min-h-5 text-[13px] text-fg-muted">
              {quick ? `Signing in as ${quick.name}…` : 'Pick an account to sign in with one click.'}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
