'use client';

import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Button, notify } from '@/components/ui';
import { authApi } from '@/lib/api/auth';
import { useApiForm } from '@/lib/forms';
import { newPasswordSchema } from '@/lib/password';
import { ME_KEY } from '@/lib/session';
import { Form, TextField } from './form';
import { NewPasswordFields } from './password-fields';

const schema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: newPasswordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a password different from the current one' });

/** SCR-72 and SCR-98. The API revokes other sessions and sets new cookies, so the user stays signed in. */
export function ChangePasswordForm({ currentLabel = 'Current password', onDone }: { currentLabel?: string; onDone: () => void }) {
  const qc = useQueryClient();
  const form = useApiForm(schema, { defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  return (
    <Form
      form={form}
      className="flex flex-col gap-3"
      onSubmit={async (v) => {
        await authApi.changePassword({ currentPassword: v.currentPassword, newPassword: v.newPassword });
        notify.success('Password changed');
        await qc.invalidateQueries({ queryKey: ME_KEY });
        form.reset(undefined, { keepValues: true });
        onDone();
      }}
    >
      <TextField name="currentPassword" label={currentLabel} type="password" autoComplete="current-password" required />
      <NewPasswordFields />
      <Button type="submit" variant="primary" size="lg" loading={form.formState.isSubmitting}>
        Change password
      </Button>
    </Form>
  );
}
