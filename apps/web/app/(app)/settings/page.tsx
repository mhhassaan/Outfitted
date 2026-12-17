'use client';

import Link from 'next/link';
import { ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { can, useSession } from '@/lib/session';
import { SETTINGS_AREAS } from './_components/nav';

export default function SettingsHomePage() {
  const { me, isLoading, error, refetch } = useSession();
  const areas = SETTINGS_AREAS.filter((a) => can(me, a.perms));
  return (
    <>
      <PageHeader title="Settings" description="Master data, access and policy for the whole company." />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {areas.map((a) => (
            <li key={a.href}>
              <Link href={a.href} className="press flex h-full gap-3 rounded-card border border-border bg-surface p-4 transition-colors duration-150 hover:border-border-strong hover:bg-surface-2">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
                  <a.icon className="size-4.5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{a.label}</span>
                  <span className="mt-0.5 block max-w-[40ch] text-[13px] text-fg-muted">{a.description}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
