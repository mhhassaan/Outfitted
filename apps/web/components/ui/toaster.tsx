'use client';

import { useTheme } from 'next-themes';
import { Toaster as Sonner, toast } from 'sonner';
import { ApiError } from '@/lib/api/errors';

/** One Toaster per app. Success 5 s, errors stay until dismissed (UI-011). Sonner announces with aria-live. */
export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      position="bottom-right"
      mobileOffset={{ bottom: 80, left: 12, right: 12 }}
      closeButton
      toastOptions={{ duration: 5000, classNames: { toast: 'font-sans' } }}
    />
  );
}

export const notify = {
  success: (message: string) => toast.success(message, { duration: 5000 }),
  info: (message: string) => toast(message, { duration: 5000 }),
  /** Error toasts stay until dismissed. */
  error: (e: unknown, fallback = 'Something went wrong') => {
    const message = e instanceof Error ? e.message : fallback;
    const rid = e instanceof ApiError ? e.requestId : null;
    return toast.error(message, { duration: Infinity, description: rid ? `Request id ${rid}` : undefined });
  },
};
