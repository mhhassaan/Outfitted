'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CircleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { DashboardMetric, DashboardPanel, DashboardRow } from '@outfitted/shared';
import { ApproveDialog, OverrideDialog } from '@/components/approvals/dialogs';
import { Button, Card, CardHeader, CardTitle, DateText, Dialog, ErrorState, Money, Skeleton, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api/client';
import { formatNumber } from '@/lib/format';
import { cn, sentenceCase } from '@/lib/utils';

const percent = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 1 });

export type Action = { row: DashboardRow; kind: 'approve' | 'override' };
type OverrideStep = { id: string; stepOrder: number; status: string; approver: { name: string } };

function MetricValue({ metric }: { metric: DashboardMetric }) {
  if (metric.format === 'status' && typeof metric.value === 'string') return <StatusBadge value={metric.value} />;
  if (metric.format === 'money') return <Money value={metric.value} className="whitespace-normal" />;
  if (metric.value === null) return <span aria-label="No decisions in this period">—</span>;
  if (typeof metric.value === 'string') return metric.value;
  return metric.format === 'percent' ? `${percent.format(metric.value)}%` : formatNumber(metric.value);
}

function MetricTile({ metric }: { metric: DashboardMetric }) {
  return (
    <div className="relative min-w-0 bg-surface">
      <div className="flex h-full flex-col gap-1.5 p-4">
        <dt className="flex min-h-5 items-start gap-1.5 text-xs text-fg-muted">
          {metric.attention && <CircleAlert className="mt-px size-3.5 shrink-0 text-warning-fg" aria-label="Needs attention" />}
          {sentenceCase(metric.label)}
        </dt>
        <dd className="break-words text-xl font-semibold tracking-tight tnum sm:text-2xl">
          {metric.href ? (
            <Link href={metric.href} className="block rounded-control after:absolute after:inset-0 hover:text-accent">
              <span className="sr-only">{sentenceCase(metric.label)}: </span>
              <MetricValue metric={metric} />
            </Link>
          ) : (
            <MetricValue metric={metric} />
          )}
        </dd>
      </div>
    </div>
  );
}

function StatusDistribution({ metrics }: { metrics: DashboardMetric[] }) {
  const [total, ...statuses] = metrics;
  if (!total) return null;
  const max = Math.max(1, ...statuses.map((metric) => Number(metric.value)));
  return (
    <div className="px-4 py-3">
      <dl className="mb-3 flex items-center justify-between border-b border-border pb-3">
        <dt className="text-[13px] text-fg-muted">{total.label}</dt>
        <dd className="text-xl font-semibold tnum">
          <MetricValue metric={total} />
        </dd>
      </dl>
      {statuses.length === 0 ? (
        <p className="py-1 text-[13px] text-fg-muted">No assets to show.</p>
      ) : (
        <ul className="space-y-2">
          {statuses.map((metric) => (
            <li key={metric.label} className="grid grid-cols-[minmax(7rem,1fr)_minmax(0,2fr)_3ch] items-center gap-3 text-[13px]">
              {metric.href ? (
                <Link href={metric.href} className="rounded-control hover:text-accent hover:underline">
                  {sentenceCase(metric.label)}
                </Link>
              ) : (
                <span>{sentenceCase(metric.label)}</span>
              )}
              <span className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(Number(metric.value) / max) * 100}%` }} />
              </span>
              <span className="text-right tnum">
                <MetricValue metric={metric} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SummaryRow({ row, onAction }: { row: DashboardRow; onAction: (action: Action) => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
      <div className="min-w-0 flex-1 basis-32">
        {row.href ? (
          <Link href={row.href} className="break-words rounded-control font-medium hover:text-accent hover:underline">
            {row.label}
          </Link>
        ) : (
          <span className="break-words font-medium">{row.label}</span>
        )}
        {row.detail && <p className="mt-0.5 break-words text-xs text-fg-muted">{row.detail}</p>}
      </div>
      {row.date !== undefined && <DateText value={row.date} className="text-xs text-fg-muted" />}
      {row.status && <StatusBadge value={row.status} />}
      {(row.approval?.canApprove || row.approval?.canOverride) && (
        <div className="flex shrink-0 items-center gap-1">
          {row.approval.canApprove && (
            <Button size="sm" aria-label={`Approve ${row.label}`} onClick={() => onAction({ row, kind: 'approve' })}>
              Approve
            </Button>
          )}
          {row.approval.canOverride && (
            <Button size="sm" variant="ghost" aria-label={`Override ${row.label}`} onClick={() => onAction({ row, kind: 'override' })}>
              Override
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function OverviewPanel({ panel, onAction }: { panel: DashboardPanel; onAction: (action: Action) => void }) {
  const wide = panel.id === 'personal' || panel.id === 'approvals' || panel.id === 'portfolio';
  return (
    <Card className={cn('min-w-0 overflow-hidden', wide && 'md:col-span-2')} data-widget={panel.id}>
      <CardHeader>
        <CardTitle>{panel.title}</CardTitle>
        {panel.href && (
          <Link href={panel.href} aria-label={`Open ${panel.title}`} className="inline-flex items-center gap-1 rounded-control text-xs text-accent hover:underline">
            Open <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </CardHeader>
      {panel.metrics &&
        panel.metrics.length > 0 &&
        (panel.id === 'assets' ? (
          <StatusDistribution metrics={panel.metrics} />
        ) : (
          <dl className={cn('grid grid-cols-2 gap-px bg-border', wide && 'lg:grid-cols-[repeat(auto-fit,minmax(8.25rem,1fr))]')}>
            {panel.metrics.map((metric) => (
              <MetricTile key={metric.label} metric={metric} />
            ))}
          </dl>
        ))}
      {panel.rows && (
        <div className={cn(panel.metrics?.length && 'border-t border-border')}>
          {panel.rows.length ? (
            <ul className="divide-y divide-border">
              {panel.rows.map((row) => (
                <SummaryRow key={row.id} row={row} onAction={onAction} />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-[13px] text-fg-muted">{panel.empty}</p>
          )}
        </div>
      )}
    </Card>
  );
}

export function DecisionDialog({ action, onClose, onDone }: { action: Action; onClose: () => void; onDone: () => void }) {
  const row = action.row;
  const detail = useQuery({
    queryKey: ['approvals', 'dashboard-override', row.id],
    queryFn: ({ signal }) => api.get<{ stepOrder: number; steps: OverrideStep[] }>(`/approvals/${row.id}`, undefined, { signal }),
    enabled: action.kind === 'override',
  });
  const common = { approvalId: row.id, subject: row.label, open: true, onOpenChange: (open: boolean) => !open && onClose(), onDone };
  if (action.kind === 'approve') return <ApproveDialog {...common} writeOff={row.approval?.subjectType === 'WRITE_OFF'} />;
  if (detail.isPending || detail.isError) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()} title="Override approval" description={row.label} footer={<Button onClick={onClose}>Cancel</Button>}>
        <div className="min-h-24" role="status">
          {detail.isPending ? (
            <div className="space-y-2" aria-label="Loading approval chain">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-3/5" />
              <span className="sr-only">Loading approval chain…</span>
            </div>
          ) : (
            <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
          )}
        </div>
      </Dialog>
    );
  }
  const skipped = detail.data.steps
    .filter((step) => step.stepOrder > detail.data.stepOrder && ['PENDING', 'ESCALATED'].includes(step.status))
    .map((step) => ({ id: step.id, stepOrder: step.stepOrder, approverName: step.approver.name }));
  return <OverrideDialog {...common} requester={row.approval?.requester} skipped={skipped} />;
}

export function DashboardPanels({ panels, onDecision }: { panels: DashboardPanel[]; onDecision: () => void }) {
  const [action, setAction] = useState<Action | null>(null);
  return (
    <>
      {action && (
        <DecisionDialog
          key={`${action.kind}-${action.row.id}`}
          action={action}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            onDecision();
          }}
        />
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        {panels.map((panel) => (
          <OverviewPanel key={panel.id} panel={panel} onAction={setAction} />
        ))}
      </div>
    </>
  );
}
