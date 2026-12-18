'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { z } from 'zod';
import { AuthCard } from '@/components/forms/auth-card';
import { Form } from '@/components/forms/form';
import { NewPasswordFields } from '@/components/forms/password-fields';
import { Button, notify } from '@/components/ui';
import { authApi } from '@/lib/api/auth';
import { useApiForm } from '@/lib/forms';
import { newPasswordSchema } from '@/lib/password';

const schema = z.object({ newPassword: newPasswordSchema, confirm: z.string() }).refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function ResetForm() {
  const router = useRouter();
  const urlToken = useSearchParams().get('token') ?? '';
  // Keep the one-time token in memory and take it out of the address bar, history and later Referer values.
  const [token, setToken] = useState(urlToken);
  useEffect(() => {
    if (!urlToken) return;
    setToken(urlToken);
    window.history.replaceState(null, '', window.location.pathname);
  }, [urlToken]);
  const form = useApiForm(schema, { defaultValues: { newPassword: '', confirm: '' } });
  if (token.length < 20) {
    return (
      <AuthCard
        title="Reset link not valid"
        description="This link is incomplete. Ask for a new one."
        footer={
          <Link href="/forgot-password" className="text-accent hover:underline">
            Request a new link
          </Link>
        }
      >
        <p className="text-[13px] text-fg-muted">Reset links expire after 30 minutes and work once.</p>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="Set a new password"
      footer={
        <Link href="/login" className="text-accent hover:underline">
          Back to sign in
        </Link>
      }
    >
      <Form
        form={form}
        guardUnsaved={false}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          await authApi.resetPassword({ token, newPassword: v.newPassword });
          notify.success('Password changed. Sign in with the new password.');
          router.replace('/login');
        }}
      >
        <NewPasswordFields />
        <Button type="submit" variant="primary" size="lg" loading={form.formState.isSubmitting}>
          Change password
        </Button>
      </Form>
    </AuthCard>
  );
}
