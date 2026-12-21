'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorState } from '@/components/ui';
import { api } from '@/lib/api/client';
import { useSession } from '@/lib/session';
import { safeReturnTo } from '@/lib/utils';

/** Stored alerts refer to approval steps. Resolve the record through the authenticated detail endpoint. */
export default function ApprovalLinkPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useSession();
  const router = useRouter();
  const { data, error, refetch } = useQuery({
    queryKey: ['approvals', 'notification', me?.user.id, id],
    queryFn: ({ signal }) => api.get<{ subject: { link?: string } }>(`/approvals/${encodeURIComponent(id)}`, undefined, { signal }),
    enabled: !!me,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (data) router.replace(safeReturnTo(data.subject.link, '/approvals'));
  }, [data, router]);
  if (error) return <ErrorState title="Could not open this approval" error={error} onRetry={() => void refetch()} />;
  return (
    <p role="status" className="text-sm text-fg-muted">
      Opening approval…
    </p>
  );
}
