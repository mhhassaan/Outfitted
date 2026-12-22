'use client';

import { ListViews } from './list-views';
import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronsUpDown, MoreHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Checkbox, DropdownMenu, EmptyState, ErrorState, IconButton, Pagination, Skeleton, type MenuEntryDef } from '@/components/ui';
import type { Page } from '@/lib/api/types';
import type { useListParams } from '@/lib/hooks/use-url-state';
import { plural, cn } from '@/lib/utils';

export interface Column<T> {
  /** Stable id. Also the API sort field unless `sortField` is given. */
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  sortField?: string;
  align?: 'left' | 'right';
  className?: string;
  /** The first line of the card on phones (UI-015). Default: the first column. */
  primary?: boolean;
  /** Leave out of the phone card. */
  hideOnCard?: boolean;
}

export type ListState = ReturnType<typeof useListParams>;

export interface DataTableProps<T> {
  columns: Column<T>[];
  /** `useQuery(listOptions(...))`. */
  query: UseQueryResult<Page<T>>;
  /** `useListParams()` of the screen: page, size, sort and filters live in the URL (UI-003). */
  list: ListState;
  rowKey: (row: T) => string;
  /** Row actions, reachable by Tab (UI-006). Return [] for none. */
  rowActions?: (row: T) => MenuEntryDef[];
  onRowClick?: (row: T) => void;
  /** Turns on checkboxes; the bottom bar shows what you return. */
  selectionActions?: (selected: T[], clear: () => void) => ReactNode;
  /** Search box, filters, export button. */
  toolbar?: ReactNode;
  /** Shown when the list is empty without filters. With filters, "No results" and a clear button appear instead (UI-007). */
  empty: { title: string; description?: ReactNode; action?: ReactNode };
  caption: string;
}

const SKELETON_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-2/5'];

/** Enter or Space on the row itself (not on a link or button inside it) runs the row action. */
function activateOnKey(e: KeyboardEvent<HTMLElement>, run: () => void) {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    run();
  }
}

function SortIcon({ dir }: { dir: 'asc' | 'desc' | null }) {
  const I = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ChevronsUpDown;
  return <I className={cn('size-3', !dir && 'text-fg-subtle opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100')} aria-hidden />;
}

/**
 * Server-driven table (UI-003, UI-006, UI-008, UI-015): sticky header, sortable columns, row selection with a bottom action
 * bar, row actions, skeleton rows, empty and error states, cards below 640 px. All state is in the URL.
 */
export function DataTable<T>({ columns, query, list, rowKey, rowActions, onRowClick, selectionActions, toolbar, empty, caption }: DataTableProps<T>) {
  const { params, setSort, setPage, setPageSize, clearFilters, activeFilterCount } = list;
  const [selected, setSelected] = useState<Record<string, T>>({});
  const rows = query.data?.items ?? [];
  const selectable = !!selectionActions;
  const selectedRows = Object.values(selected);

  // A new page or a new filter is a new selection.
  const listKey = JSON.stringify([params.page, params.pageSize, params.q, params.filters, params.sort]);
  useEffect(() => setSelected({}), [listKey]);

  const allOnPage = rows.length > 0 && rows.every((r) => selected[rowKey(r)]);
  const someOnPage = rows.some((r) => selected[rowKey(r)]);
  const toggleAll = (on: boolean) => setSelected(on ? Object.fromEntries(rows.map((r) => [rowKey(r), r])) : {});
  const toggle = (r: T, on: boolean) =>
    setSelected((s) => {
      const next = { ...s };
      if (on) next[rowKey(r)] = r;
      else delete next[rowKey(r)];
      return next;
    });

  const sortOf = (c: Column<T>) => c.sortField ?? c.key;
  const dirOf = (c: Column<T>) => (params.sort?.field === sortOf(c) ? params.sort.direction : null);
  const cycle = (c: Column<T>) => {
    const d = dirOf(c);
    setSort(d === null ? { field: sortOf(c), direction: 'asc' } : d === 'asc' ? { field: sortOf(c), direction: 'desc' } : null);
  };

  const primary = useMemo(() => columns.find((c) => c.primary) ?? columns[0], [columns]);
  const loading = query.isPending;
  const total = query.data?.total ?? 0;

  let body: ReactNode;
  if (query.isError && !query.data) {
    body = <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  } else if (!loading && rows.length === 0) {
    body =
      activeFilterCount > 0 ? (
        <EmptyState
          title="No results"
          description="Nothing matches these filters."
          action={
            <button className="press h-8 rounded-control border border-border-strong px-3 text-[13px] hover:bg-surface-2" onClick={clearFilters}>
              Clear filters
            </button>
          }
        />
      ) : (
        <EmptyState title={empty.title} description={empty.description} action={empty.action} />
      );
  } else {
    body = (
      <>
        <ul className="divide-y divide-border sm:hidden" aria-label={caption} aria-busy={loading || query.isPlaceholderData}>
          {loading
            ? Array.from({ length: 6 }, (_, i) => (
                <li key={i} className="flex items-start gap-2 p-3">
                  {selectable && <Skeleton className="mt-0.5 size-4" />}
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-3 w-3/5" />
                  </div>
                  {rowActions && <Skeleton className="size-7" />}
                </li>
              ))
            : rows.map((r) => {
                const actions = rowActions?.(r) ?? [];
                return (
                  <li key={rowKey(r)} className="flex items-start gap-2 p-3">
                    {selectable && <Checkbox aria-label="Select row" checked={!!selected[rowKey(r)]} onCheckedChange={(v) => toggle(r, v)} className="mt-0.5" />}
                    <div
                      className={cn('min-w-0 flex-1', onRowClick && 'cursor-pointer rounded-control active:bg-surface-2')}
                      onClick={() => onRowClick?.(r)}
                      {...(onRowClick ? { tabIndex: 0, onKeyDown: (e: KeyboardEvent<HTMLElement>) => activateOnKey(e, () => onRowClick(r)) } : {})}
                    >
                      <div className="font-medium">{primary.cell(r)}</div>
                      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
                        {columns
                          .filter((c) => c !== primary && !c.hideOnCard)
                          .map((c) => (
                            <div key={c.key} className="contents">
                              <dt className="text-fg-muted">{c.header}</dt>
                              <dd className="min-w-0 break-words">{c.cell(r)}</dd>
                            </div>
                          ))}
                      </dl>
                    </div>
                    {actions.length > 0 && (
                      <DropdownMenu
                        trigger={
                          <IconButton label="Row actions" size="sm">
                            <MoreHorizontal className="size-4" aria-hidden />
                          </IconButton>
                        }
                        entries={actions}
                      />
                    )}
                  </li>
                );
              })}
        </ul>
        <div className="hidden max-h-[calc(100dvh-14rem)] min-h-40 overflow-auto overscroll-contain sm:block">
          <table className="w-full border-separate border-spacing-0 text-[13px]" aria-busy={loading || query.isPlaceholderData}>
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                {selectable && (
                  <th scope="col" className="sticky top-0 z-10 w-9 border-b border-border bg-surface-2 px-3">
                    <Checkbox aria-label="Select all rows on this page" checked={allOnPage} indeterminate={someOnPage && !allOnPage} onCheckedChange={toggleAll} />
                  </th>
                )}
                {columns.map((c) => {
                  const dir = dirOf(c);
                  return (
                    <th
                      key={c.key}
                      scope="col"
                      aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                      className={cn(
                        'sticky top-0 z-10 h-9 border-b border-border bg-surface-2 px-3 text-left text-xs font-medium whitespace-nowrap text-fg-muted',
                        c.align === 'right' && 'text-right',
                        c.className,
                      )}
                    >
                      {c.sortable ? (
                        <button type="button" onClick={() => cycle(c)} className={cn('group inline-flex items-center gap-1 hover:text-fg', c.align === 'right' && 'flex-row-reverse')}>
                          {c.header}
                          <SortIcon dir={dir} />
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  );
                })}
                {rowActions && (
                  <th scope="col" className="sticky top-0 z-10 w-10 border-b border-border bg-surface-2">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className={cn(query.isPlaceholderData && 'opacity-60')}>
              {loading
                ? Array.from({ length: Math.min(params.pageSize, 10) }, (_, i) => (
                    <tr key={i} aria-hidden>
                      {selectable && (
                        <td className="w-9 border-b border-border px-3">
                          <Skeleton className="size-4" />
                        </td>
                      )}
                      {columns.map((c, ci) => (
                        <td key={c.key} className={cn('h-9 border-b border-border px-3 py-1', c.align === 'right' && 'text-right', c.className)}>
                          <Skeleton className={cn('h-4', c.align === 'right' && 'ml-auto', SKELETON_WIDTHS[(i + ci) % SKELETON_WIDTHS.length])} />
                        </td>
                      ))}
                      {rowActions && (
                        <td className="w-10 border-b border-border px-1">
                          <Skeleton className="mx-auto size-7" />
                        </td>
                      )}
                    </tr>
                  ))
                : rows.map((r) => {
                    const k = rowKey(r);
                    const actions = rowActions?.(r) ?? [];
                    return (
                      <tr
                        key={k}
                        data-selected={selected[k] ? '' : undefined}
                        onClick={onRowClick ? () => onRowClick(r) : undefined}
                        {...(onRowClick ? { tabIndex: 0, onKeyDown: (e: KeyboardEvent<HTMLElement>) => activateOnKey(e, () => onRowClick(r)) } : {})}
                        className={cn('group/row hover:bg-surface-2 data-[selected]:bg-accent-soft', onRowClick && 'cursor-pointer focus-visible:bg-surface-2 focus-visible:outline-offset-[-2px]')}
                      >
                        {selectable && (
                          <td className="w-9 border-b border-border px-3" onClick={(e) => e.stopPropagation()}>
                            <Checkbox aria-label="Select row" checked={!!selected[k]} onCheckedChange={(v) => toggle(r, v)} />
                          </td>
                        )}
                        {columns.map((c) => (
                          <td key={c.key} className={cn('h-9 border-b border-border px-3 py-1 whitespace-nowrap', c.align === 'right' && 'text-right', c.className)}>
                            {c.cell(r)}
                          </td>
                        ))}
                        {rowActions && (
                          <td className="w-10 border-b border-border px-1" onClick={(e) => e.stopPropagation()}>
                            {actions.length > 0 && (
                              <DropdownMenu
                                trigger={
                                  <IconButton label="Row actions" size="sm">
                                    <MoreHorizontal className="size-4" aria-hidden />
                                  </IconButton>
                                }
                                entries={actions}
                              />
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      {toolbar && (
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          <ListViews list={list} />
        </div>
      )}
      <div className="overflow-clip rounded-card border border-border bg-surface">{body}</div>
      {(total > 0 || loading) && <Pagination page={params.page} pageSize={params.pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      {selectable && selectedRows.length > 0 && (
        <div
          role="region"
          aria-label="Selected rows"
          className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-2xl items-center gap-3 rounded-card border border-border bg-surface px-3 py-2 shadow-[var(--shadow-float)]"
        >
          <span className="text-[13px] font-medium tnum">{plural(selectedRows.length, 'row')} selected</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">{selectionActions?.(selectedRows, () => setSelected({}))}</div>
          <IconButton label="Clear selection" size="sm" onClick={() => setSelected({})}>
            <X className="size-4" aria-hidden />
          </IconButton>
        </div>
      )}
    </section>
  );
}
