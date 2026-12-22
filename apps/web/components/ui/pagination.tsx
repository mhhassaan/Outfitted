'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_SIZES } from '@/lib/hooks/use-url-state';
import { formatNumber } from '@/lib/format';
import { IconButton } from './button';
import { Select } from './select';

/** Row-count summary, page size (25/50/100) and previous/next (UI-003). */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (p: number) => void;
  onPageSizeChange?: (s: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-fg-muted tnum">
      <p aria-live="polite">{total === 0 ? '0 rows' : `${formatNumber(from)}–${formatNumber(to)} of ${formatNumber(total)}`}</p>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <Select
            aria-label="Rows per page"
            className="w-[8.5rem] shrink-0"
            value={String(pageSize)}
            onValueChange={(v) => v && onPageSizeChange(Number(v))}
            options={PAGE_SIZES.map((s) => ({ value: String(s), label: `${s} / page` }))}
          />
        )}
        <span className="whitespace-nowrap">
          Page {page} of {pages}
        </span>
        <IconButton label="Previous page" size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft className="size-4" aria-hidden />
        </IconButton>
        <IconButton label="Next page" size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
          <ChevronRight className="size-4" aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
