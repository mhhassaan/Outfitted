'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, LogOut, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardBody, ConfirmDialog, DateText, EmptyState, ErrorState, PageHeader, Skeleton, notify } from '@/components/ui';
import { authApi } from '@/lib/api/auth';
import { errorMessage } from '@/lib/api/errors';
import { plural } from '@/lib/utils';

type Session = Awaited<ReturnType<typeof authApi.listSessions>>[number];

/** "Chrome on Windows" from a user agent string. Unknown agents show as "Unknown browser". */
function describeAgent(ua: string | null): { label: string; mobile: boolean } {
  if (!ua) return { label: 'Unknown browser', mobile: false };
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl/i.test(ua)
              ? 'Command line'
              : null;
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  return { label: browser && os ? `${browser} on ${os}` : (browser ?? os ?? 'Unknown browser'), mobile: /Android|iPhone|iPad|Mobile/.test(ua) };
}

export default function SessionsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['auth', 'sessions'], queryFn: authApi.listSessions });
  const [target, setTarget] = useState<Session | 'others' | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: ['auth', 'sessions'] });
  const one = useMutation({
    mutationFn: (id: string) => authApi.revokeSession(id),
    onSuccess: () => {
      notify.success('Signed out');
      setTarget(null);
      done();
    },
    onError: (e) => {
      notify.error(e);
      setTarget(null);
    },
  });
  const others = useMutation({
    mutationFn: () => authApi.revokeOtherSessions(),
    onSuccess: () => {
      notify.success('Signed out of every other session');
      setTarget(null);
      done();
    },
    onError: (e) => notify.error(errorMessage(e)),
  });
  const items = q.data ?? [];
  const otherCount = items.filter((s) => !s.current).length;
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="My sessions"
        breadcrumbs={[{ label: 'My account', href: '/profile' }, { label: 'My sessions' }]}
        description="Where you are signed in. Sign out of any you do not recognise, then change your password."
        actions={
          <Button disabled={otherCount === 0} onClick={() => setTarget('others')} leftIcon={<LogOut className="size-3.5" aria-hidden />}>
            Sign out of all other sessions
          </Button>
        }
      />
      {q.isLoading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title="No active sessions" />
      ) : (
        <Card>
          <CardBody className="p-0">
            <ul className="divide-y divide-border" aria-label={plural(items.length, 'active session')}>
              {items.map((s) => {
                const a = describeAgent(s.userAgent);
                const Icon = a.mobile ? Smartphone : Laptop;
                return (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                    <Icon className="size-5 shrink-0 text-fg-subtle" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
                        <span className="truncate">{a.label}</span>
                        {s.current && <Badge tone="success">This session</Badge>}
                      </p>
                      <p className="text-xs text-fg-muted">
                        <span className="tnum">{s.ip ?? 'Unknown address'}</span> · signed in <DateText value={s.createdAt} withTime /> · last active <DateText value={s.lastActivityAt} withTime />
                      </p>
                    </div>
                    {!s.current && (
                      <Button size="sm" onClick={() => setTarget(s)}>
                        Sign out
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>
      )}
      <ConfirmDialog
        open={target !== null && target !== 'others'}
        onOpenChange={(o) => !o && setTarget(null)}
        title="Sign out this session?"
        description={target && target !== 'others' ? `${describeAgent(target.userAgent).label} (${target.ip ?? 'unknown address'}) will be signed out.` : undefined}
        confirmLabel="Sign out"
        destructive
        loading={one.isPending}
        onConfirm={() => {
          if (target && target !== 'others') one.mutate(target.id);
        }}
      />
      <ConfirmDialog
        open={target === 'others'}
        onOpenChange={(o) => !o && setTarget(null)}
        title="Sign out of all other sessions?"
        description={`${plural(otherCount, 'other session')} will end. This session stays signed in.`}
        confirmLabel="Sign out all others"
        destructive
        loading={others.isPending}
        onConfirm={() => others.mutate()}
      />
    </div>
  );
}
