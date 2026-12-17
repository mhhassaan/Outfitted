'use client';

import { ErrorState } from '@/components/ui';

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[60dvh] items-center justify-center">
      <ErrorState title="Something went wrong on this page" error={error} onRetry={reset} requestId={error.digest ?? null} />
    </div>
  );
}
