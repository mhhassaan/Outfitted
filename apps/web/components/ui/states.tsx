'use client';

import { AlertCircle, Inbox, ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api/errors';
import { Button } from './button';

/** UI-007: short explanation and, when the user may create the record, a primary action. */
export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-surface-2 text-fg-subtle [&_svg]:size-5">{icon ?? <Inbox aria-hidden />}</div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description && <p className="max-w-[48ch] text-[13px] text-fg-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** The one wording for every denied screen: no role or permission names (Hassaan's rule). */
export function NoAccess() {
  return <EmptyState icon={<ShieldAlert aria-hidden />} title="You do not have access" description="Ask your admin." />;
}

/** UI-009: message, request id from `x-request-id`, and Retry. */
export function ErrorState({ error, onRetry, title = 'Could not load this', requestId }: { error?: unknown; onRetry?: () => void; title?: string; requestId?: string | null }) {
  if (error instanceof ApiError && error.status === 403) return <NoAccess />;
  const message = error instanceof Error ? error.message : 'Something went wrong';
  const rid = requestId ?? (error instanceof ApiError ? error.requestId : null);
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-danger-bg text-danger-fg">
        <AlertCircle className="size-5" aria-hidden />
      </div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="max-w-[48ch] text-[13px] text-fg-muted">{message}</p>
      {rid && (
        <p className="text-xs text-fg-subtle">
          Request id <code className="font-mono">{rid}</code>
        </p>
      )}
      {onRetry && (
        <Button className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
