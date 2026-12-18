'use client';

import { useFormContext, useWatch } from 'react-hook-form';
import { passwordStrength } from '@/lib/password';
import { cn } from '@/lib/utils';
import { TextField } from './form';

/** New password + confirm with a strength hint. Use inside `<Form>`; the schema needs `newPassword` and `confirm`. */
export function NewPasswordFields() {
  const { control } = useFormContext();
  const value = (useWatch({ control, name: 'newPassword' }) as string | undefined) ?? '';
  const s = passwordStrength(value);
  return (
    <>
      <TextField name="newPassword" label="New password" type="password" autoComplete="new-password" required hint="At least 10 characters. Not a common password, and not your name or email." />
      {value && (
        <div className="-mt-1.5 flex items-center gap-2" aria-live="polite">
          <div className="flex flex-1 gap-1" aria-hidden>
            {[1, 2, 3].map((i) => (
              <span key={i} className={cn('h-1 flex-1 rounded-full bg-surface-3', s.score >= i && (s.score === 1 ? 'bg-warning-fg' : 'bg-success-fg'))} />
            ))}
          </div>
          <span className="text-xs text-fg-muted">{s.label}</span>
        </div>
      )}
      <TextField name="confirm" label="Confirm new password" type="password" autoComplete="new-password" required />
    </>
  );
}
