'use client';

import { Banknote, KeyRound, Landmark, Package, Siren, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { DashboardMetric, DashboardPanel, DashboardRow } from '@outfitted/shared';
import { Button, Skeleton, StatusBadge } from '@/components/ui';
import { LinkButton } from '@/components/ui/button';
import { formatMoney, formatNumber } from '@/lib/format';
import { cn, sentenceCase } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/lib/api/dashboard';
import { DecisionDialog, type Action } from './dashboard-panels';
import { TrendChart } from './trend-chart';

/**
 * Executive (Super Admin) dashboard. SRS v1.3 SCR-79 and FR-RPT-013 list exactly these items:
 * all pending approvals by age with Approve and Override, executive overrides in 90 days, total assets and book value,
 * license and purchase spend this month, open urgent requests, approval turnaround against the 95% target, audit chain status.
 * The "Waiting for me" block (FR-NTF-021) is shown above this component by the page. Nothing else belongs here.
 *
 * Layout rules, so a change in the data never changes the layout: cards in a row stretch to one height, the list has a fixed
 * number of slots, text is one line with an ellipsis, numbers never wrap.
 */

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 1 });

type Panels = Record<string, DashboardPanel | undefined>;

const find = (panels: Panels, id: string, label: string): DashboardMetric | undefined => panels[id]?.metrics?.find((m) => m.label === label);

/** Short text for a metric. Money is compact (PKR 96.4M); the full amount goes in `title`. */
function show(m: DashboardMetric | undefined): { text: string; title?: string } {
  if (!m || m.value === null || m.value === undefined) return { text: '—' };
  if (m.format === 'money') {
    const n = Number(m.value);
    return { text: Number.isNaN(n) ? '—' : `PKR ${compact.format(n)}`, title: formatMoney(m.value) };
  }
  if (typeof m.value === 'string') return { text: sentenceCase(m.value.replaceAll('_', ' ').toLowerCase()) };
  return { text: m.format === 'percent' ? `${percent.format(m.value)}%` : formatNumber(m.value) };
}

function ValueLink({ metric, loading, className }: { metric?: DashboardMetric; loading?: boolean; className?: string }) {
  const v = show(metric);
  if (loading) return <Skeleton className="h-6 w-20" />;
  return metric?.href ? (
    <Link href={metric.href} title={v.title} className={cn('rounded-control after:absolute after:inset-0 hover:text-accent', className)}>
      {v.text}
    </Link>
  ) : (
    <span title={v.title} className={className}>
      {v.text}
    </span>
  );
}

function Kpi({ icon: Icon, label, sub, metric, loading, danger }: { icon: LucideIcon; label: string; sub: string; metric?: DashboardMetric; loading?: boolean; danger?: boolean }) {
  return (
    <div className="relative flex h-24 min-w-0 items-start gap-3 bg-surface px-4 py-3.5">
      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control', danger ? 'bg-danger-bg text-danger-fg' : 'bg-accent-soft text-accent')}>
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <dt className="truncate text-[11.5px] text-fg-muted">{label}</dt>
        <dd className="h-7 truncate whitespace-nowrap text-[22px] font-semibold leading-7 tracking-tight tnum">
          <ValueLink metric={metric} loading={loading} className={danger ? 'text-danger-fg' : undefined} />
        </dd>
        <p className="truncate text-[11.5px] text-fg-muted">{sub}</p>
      </div>
    </div>
  );
}

function KpiBar({ panels, loading }: { panels: Panels; loading?: boolean }) {
  const urgent = find(panels, 'request-queue', 'Open urgent requests');
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
      <Kpi icon={Package} label="Total assets" sub="in the register" metric={find(panels, 'assets', 'Total assets')} loading={loading} />
      <Kpi icon={Landmark} label="Book value" sub="after depreciation" metric={find(panels, 'portfolio', 'Total book value')} loading={loading} />
      <Kpi icon={KeyRound} label="License spend" sub="per month" metric={find(panels, 'portfolio', 'Monthly license spend')} loading={loading} />
      <Kpi icon={Banknote} label="Purchases" sub="this month" metric={find(panels, 'portfolio', 'PKR purchases this month')} loading={loading} />
      <Kpi icon={Siren} label="Urgent requests" sub="open now" metric={urgent} loading={loading} danger={Number(urgent?.value) > 0} />
    </dl>
  );
}

const SLOTS = 5;

function DecisionsCard({ panel, loading, onAction }: { panel?: DashboardPanel; loading?: boolean; onAction: (a: Action) => void }) {
  const rows: DashboardRow[] = panel?.rows ?? [];
  const total = Number(panel?.metrics?.[0]?.value ?? 0);
  const hasActions = rows.some((r) => r.approval?.canApprove || r.approval?.canOverride);
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface lg:col-span-2" aria-label="All pending approvals">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <h2 className="min-w-0 truncate text-sm font-semibold">
          All pending approvals
          {total > rows.length && (
            <span className="ml-2 font-normal text-fg-muted">
              showing {rows.length} of {formatNumber(total)}
            </span>
          )}
        </h2>
        <LinkButton href={panel?.href ?? '/approvals/all'} size="sm" className="shrink-0">
          Open approvals
        </LinkButton>
      </header>
      <ul>
        {Array.from({ length: SLOTS }, (_, i) => {
          const row = rows[i];
          const first = i === 0 && !row && !loading;
          return (
            <li key={row?.id ?? i} className={cn('flex h-14 items-center gap-3 px-4 text-[13px]', row && i > 0 && 'border-t border-border')} aria-hidden={!row && !first ? true : undefined}>
              {row ? (
                <>
                  <div className="min-w-0 flex-1">
                    {row.href ? (
                      <Link href={row.href} title={row.label} className="block truncate rounded-control font-medium hover:text-accent hover:underline">
                        {sentenceCase(row.label)}
                      </Link>
                    ) : (
                      <span title={row.label} className="block truncate font-medium">
                        {sentenceCase(row.label)}
                      </span>
                    )}
                    {row.detail && (
                      <p title={row.detail} className="truncate text-xs text-fg-muted">
                        {row.detail}
                      </p>
                    )}
                  </div>
                  {row.status && (
                    <span className="flex min-w-36 shrink-0 justify-end">
                      <StatusBadge value={row.status} />
                    </span>
                  )}
                  {hasActions && (
                    <div className="flex w-40 shrink-0 items-center justify-end gap-1">
                      {row.approval?.canApprove && (
                        <Button size="sm" variant="success" aria-label={`Approve ${row.label}`} onClick={() => onAction({ row, kind: 'approve' })}>
                          Approve
                        </Button>
                      )}
                      {row.approval?.canOverride && (
                        <Button size="sm" variant="caution" aria-label={`Override ${row.label}`} onClick={() => onAction({ row, kind: 'override' })}>
                          Override
                        </Button>
                      )}
                    </div>
                  )}
                </>
              ) : first ? (
                <span className="text-fg-muted">{panel?.empty ?? 'No approvals are waiting.'}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function GovernanceCard({ panels, loading }: { panels: Panels; loading?: boolean }) {
  const turnaround = find(panels, 'finance-approvals', 'Within 2 working days (95% target)');
  const decisions = find(panels, 'finance-approvals', 'Decisions in 90 days');
  const overrides = find(panels, 'executive-overrides', 'Overrides in 90 days');
  const audit = find(panels, 'audit-chain', 'Last verification');
  const lines = [
    {
      label: 'Approval turnaround',
      hint: `Target 95% in 2 working days · ${formatNumber(Number(decisions?.value ?? 0))} decisions in 90 days`,
      node: <ValueLink metric={turnaround} loading={loading} className={turnaround?.attention ? 'text-danger-fg' : undefined} />,
    },
    { label: 'Executive overrides', hint: 'In the last 90 days', node: <ValueLink metric={overrides} loading={loading} /> },
    { label: 'Audit chain', hint: panels['audit-chain']?.href ? 'Last verification result' : 'Not available', node: audit ? <StatusBadge value={String(audit.value)} /> : <span>—</span> },
  ];
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface" aria-label="Governance">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <h2 className="text-sm font-semibold">Governance</h2>
        <LinkButton href={panels['audit-chain']?.href ?? '/audit'} size="sm" className="shrink-0">
          Open audit log
        </LinkButton>
      </header>
      <ul className="flex flex-1 flex-col">
        {lines.map((l, i) => (
          <li key={l.label} className={cn('relative flex min-h-[4.5rem] flex-1 items-center justify-between gap-3 px-4', i > 0 && 'border-t border-border')}>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium">{l.label}</p>
              <p className="truncate text-xs text-fg-muted" title={l.hint}>
                {l.hint}
              </p>
            </div>
            <div className="shrink-0 whitespace-nowrap text-xl font-semibold tnum">{l.node}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ExecutiveDashboard({ panels, loading, onDecision }: { panels: DashboardPanel[]; loading?: boolean; onDecision: () => void }) {
  const [action, setAction] = useState<Action | null>(null);
  const by: Panels = Object.fromEntries(panels.map((p) => [p.id, p]));
  const trends = useQuery({ queryKey: ['dashboard-trends', 'executive'], queryFn: ({ signal }) => dashboardApi.trends(signal), staleTime: 5 * 60_000 });
  const charts = ['spend', 'requests'].flatMap((id) => trends.data?.series.find((x) => x.id === id) ?? []);
  return (
    <div data-executive className="flex flex-col gap-4">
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
      <KpiBar panels={by} loading={loading} />
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <DecisionsCard panel={by.approvals} loading={loading} onAction={setAction} />
        <GovernanceCard panels={by} loading={loading} />
      </div>
      {charts.length > 0 && (
        <div className={cn('grid items-stretch gap-4', charts.length > 1 && 'lg:grid-cols-2')}>
          {charts.map((series) => (
            <TrendChart key={series.id} series={series} />
          ))}
        </div>
      )}
    </div>
  );
}
