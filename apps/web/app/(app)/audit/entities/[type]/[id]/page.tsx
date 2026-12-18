'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { AuditList } from '@/components/domain/audit/entries';
import { recordHref } from '@/components/domain/audit/format';
import { readPaging, UrlPager } from '@/components/domain/audit/pager';
import { LinkButton } from '@/components/domain/people/shared';
import { ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { ApiError } from '@/lib/api/errors';
import { auditApi } from '@/lib/api/audit';
import { useUrlState } from '@/lib/hooks/use-url-state';
import { plural, sentenceCase } from '@/lib/utils';

function Screen() {
  const { type, id } = useParams<{ type: string; id: string }>();
  const { get } = useUrlState();
  const { page, pageSize } = readPaging(get);
  const q = useQuery({
    queryKey: ['audit', 'entity', type, id, page, pageSize],
    queryFn: ({ signal }) => auditApi.entityHistory(type, id, { page, pageSize }, signal),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
    retry: (n, e) => !(e instanceof ApiError && [403, 404].includes(e.status)) && n < 2,
  });
  const href = recordHref(type, id);
  const d = q.data;
  const denied = d?.items.filter((r) => r.outcome === 'DENIED').length ?? 0;
  return (
    <>
      <PageHeader
        title={`History of ${sentenceCase(type).toLowerCase()}`}
        breadcrumbs={[{ label: 'Audit log', href: '/audit' }, { label: sentenceCase(type) }]}
        description={
          <>
            Oldest first, every step with who did it, why, and what changed. <span className="font-mono text-xs break-all">{id}</span>
          </>
        }
        actions={href ? <LinkButton href={href}>Open the record</LinkButton> : undefined}
      />
      {q.isError && !d ? (
        <ErrorState error={q.error} title={q.error instanceof ApiError && q.error.status === 404 ? 'No history for this record' : 'Could not load the history'} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : (
        <>
          <p className="mb-2 text-xs text-fg-muted tnum">
            {plural(d.total, 'step')}
            {denied > 0 && `, ${plural(denied, 'denied attempt')} on this page`}
          </p>
          <AuditList rows={d.items} grouped showRecord={false} label="Record history" />
          <div className="mt-3">
            <UrlPager total={d.total} page={d.page} pageSize={d.pageSize} />
          </div>
        </>
      )}
    </>
  );
}

export default function EntityHistoryPage() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
