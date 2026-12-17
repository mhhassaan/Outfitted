'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { AuthCard } from '@/components/forms/auth-card';
import { ChangePasswordForm } from '@/components/forms/change-password-form';
import { Button } from '@/components/ui';
import { useSession, useSignOut } from '@/lib/session';
import { safeReturnTo } from '@/lib/utils';

/** SCR-98: no sidebar and no top bar until the temporary password is replaced (UI-025). */
export function FirstLogin() {
  const router = useRouter();
  const returnTo = safeReturnTo(useSearchParams().get('returnTo'));
  const { me, isLoading } = useSession();
  const signOut = useSignOut();
  useEffect(() => {
    if (me && !me.mustChangePassword) router.replace(returnTo);
  }, [me, returnTo, router]);
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <AuthCard
        title="Choose a new password"
        description={isLoading ? undefined : 'Your account uses a temporary password. Replace it to continue.'}
        footer={
          <Button variant="link" onClick={() => void signOut()}>
            Sign out
          </Button>
        }
      >
        <ChangePasswordForm currentLabel="Temporary password" onDone={() => router.replace(returnTo)} />
      </AuthCard>
    </div>
  );
}
