'use client';

import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';
import { AuthCard } from '@/components/forms/auth-card';
import { Form, TextField } from '@/components/forms/form';
import { Button } from '@/components/ui';
import { authApi } from '@/lib/api/auth';
import { useApiForm } from '@/lib/forms';

const schema = z.object({ email: z.string().min(1, 'Enter your email').email('Enter a valid email') });

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useApiForm(schema, { defaultValues: { email: '' } });
  return (
    <AuthCard
      title="Forgot password"
      description="Enter your work email. If the account exists, a reset link is sent."
      footer={
        <Link href="/login" className="text-accent hover:underline">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <div role="status" className="flex flex-col gap-2 text-[13px]">
          <p>If the account exists, a link was sent.</p>
          <p className="text-fg-muted">If you do not receive an email, ask an administrator for a temporary password.</p>
        </div>
      ) : (
        <Form
          form={form}
          guardUnsaved={false}
          className="flex flex-col gap-3"
          onSubmit={async (v) => {
            await authApi.forgotPassword(v.email);
            setSent(true);
          }}
        >
          <TextField name="email" label="Email" type="email" autoComplete="username" required />
          <Button type="submit" variant="primary" size="lg" loading={form.formState.isSubmitting}>
            Send reset link
          </Button>
        </Form>
      )}
    </AuthCard>
  );
}
