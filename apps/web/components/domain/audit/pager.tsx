'use client';

import { Pagination } from '@/components/ui';
import { useUrlState } from '@/lib/hooks/use-url-state';

/** Page and page size of the audit views, kept in the URL. */
export function UrlPager({ total, page, pageSize }: { total: number; page: number; pageSize: number }) {
  const { set } = useUrlState();
  return (
    <Pagination page={page} pageSize={pageSize} total={total} onPageChange={(p) => set({ page: p <= 1 ? null : p })} onPageSizeChange={(s) => set({ pageSize: s === 25 ? null : s, page: null })} />
  );
}

export function readPaging(get: (k: string) => string | null) {
  const page = Math.max(1, Number.parseInt(get('page') ?? '1', 10) || 1);
  const size = Number.parseInt(get('pageSize') ?? '25', 10);
  return { page, pageSize: [25, 50, 100].includes(size) ? size : 25 };
}
