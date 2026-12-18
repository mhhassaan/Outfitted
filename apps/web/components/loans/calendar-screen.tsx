'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo } from 'react';
import { DateText, EmptyState, ErrorState, PageHeader, Select, Skeleton, StatusBadge } from '@/components/ui';
import { loansApi } from '@/lib/api/loans';
import { cn } from '@/lib/utils';
import { usePool } from './loan-dialogs';
import { LoansNav } from './loans-nav';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const mondayOf = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return addDays(s, -((d.getUTCDay() + 6) % 7));
};
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const DAYNUM = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });

function Screen() {
  const router = useRouter();
  const params = useSearchParams();
  const pool = usePool();
  const models = pool.data?.models ?? [];
  const itemModelId = params.get('itemModelId') ?? models[0]?.itemModelId ?? '';
  const week = params.get('week') ?? mondayOf(ymd(new Date()));
  const go = (next: Record<string, string>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) sp.set(k, v);
    router.replace(`/loans/calendar?${sp.toString()}`);
  };
  const to = addDays(week, 27);
  const cal = useQuery({ queryKey: ['loans', 'calendar', itemModelId, week], queryFn: () => loansApi.calendar(itemModelId, week, to), enabled: !!itemModelId });
  const weeks = useMemo(() => {
    const out: (typeof cal.data extends infer T ? (T extends { days: infer D } ? D : never) : never)[] = [];
    const days = cal.data?.days ?? [];
    for (let i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7) as never);
    return out;
  }, [cal.data]);

  return (
    <>
      <PageHeader title="Loan calendar" description="When pool laptops of a model are free: loans out, holds waiting for collection, and future bookings." />
      <LoansNav />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="w-72">
          <Select
            aria-label="Item model"
            value={itemModelId}
            onValueChange={(v) => v && go({ itemModelId: v })}
            options={models.map((m) => ({ value: m.itemModelId, label: [m.manufacturer, m.name].filter(Boolean).join(' ') }))}
          />
        </div>
        <button
          type="button"
          aria-label="Previous four weeks"
          className="press inline-flex size-8 items-center justify-center rounded-control border border-border-strong bg-surface hover:bg-surface-2"
          onClick={() => go({ week: addDays(week, -28) })}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Next four weeks"
          className="press inline-flex size-8 items-center justify-center rounded-control border border-border-strong bg-surface hover:bg-surface-2"
          onClick={() => go({ week: addDays(week, 28) })}
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
        {cal.data && <span className="text-[13px] text-fg-muted">{cal.data.poolSize} in the pool</span>}
      </div>
      {pool.isError ? (
        <ErrorState error={pool.error} onRetry={() => void pool.refetch()} />
      ) : !itemModelId ? (
        <EmptyState title="No pool models" description="Flag laptops as shared pool assets to see their calendar." />
      ) : cal.isPending ? (
        <Skeleton className="h-72 w-full" />
      ) : cal.isError ? (
        <ErrorState error={cal.error} onRetry={() => void cal.refetch()} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-card border border-border bg-surface" role="table" aria-label="Free pool laptops per day">
            <div className="grid min-w-[640px] grid-cols-7 border-b border-border bg-surface-2 text-xs font-medium text-fg-muted" role="row">
              {weeks[0]?.map((d) => (
                <div key={d.date} role="columnheader" className="px-2 py-1.5">
                  {WEEKDAY.format(new Date(`${d.date}T00:00:00Z`))}
                </div>
              ))}
            </div>
            {weeks.map((w, i) => (
              <div key={i} className="grid min-w-[640px] grid-cols-7 border-b border-border last:border-0" role="row">
                {w.map((d) => {
                  const out = d.activeLoans + d.heldReservations;
                  return (
                    <div key={d.date} role="cell" className={cn('flex min-h-20 flex-col gap-1 border-r border-border px-2 py-1.5 last:border-0', d.free === 0 && 'bg-danger-soft')}>
                      <span className="text-xs text-fg-muted">{DAYNUM.format(new Date(`${d.date}T00:00:00Z`))}</span>
                      <span className={cn('tnum text-lg font-semibold', d.free === 0 ? 'text-danger' : 'text-fg')}>{d.free} free</span>
                      <span className="text-xs text-fg-muted">
                        {d.activeLoans} out{d.heldReservations ? `, ${d.heldReservations} held` : ''}
                        {out === 0 ? '' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section aria-labelledby="loans-h">
              <h2 id="loans-h" className="mb-2 text-sm font-semibold">
                Loans and holds
              </h2>
              {cal.data.loans.length === 0 ? (
                <p className="text-[13px] text-fg-muted">Nothing is out.</p>
              ) : (
                <ul className="divide-y divide-border rounded-card border border-border bg-surface">
                  {cal.data.loans.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
                      <span>
                        <span className="font-mono font-medium">{l.asset.tag}</span> <span className="text-fg-muted">{l.borrower.name}</span>
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <DateText value={l.from} /> to <DateText value={l.to} />
                        <StatusBadge value={l.status} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="queue-h">
              <h2 id="queue-h" className="mb-2 text-sm font-semibold">
                Queue
              </h2>
              {cal.data.queue.length === 0 ? (
                <p className="text-[13px] text-fg-muted">Nobody is waiting.</p>
              ) : (
                <ol className="divide-y divide-border rounded-card border border-border bg-surface">
                  {cal.data.queue.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
                      <span>
                        <span className="tnum mr-2 font-semibold">#{r.queuePosition}</span>
                        {r.user.name}
                      </span>
                      <span className="text-fg-muted">{r.neededFrom ? <DateText value={r.neededFrom} /> : 'As soon as free'}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}

/** SCR-106: per item model calendar of loans, holds and the reservation queue (four weeks at a time). */
export function CalendarScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
