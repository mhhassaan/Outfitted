'use client';

import { CircleAlert, Package, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { DashboardMetric, DashboardPanel } from '@outfitted/shared';
import { Card, CardHeader, CardTitle, LinkButton } from '@/components/ui';
import { cn, sentenceCase } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/lib/api/dashboard';
import { TrendChart } from './trend-chart';
import { DecisionDialog, DESTINATION, MetricValue, PANEL_ICON, ROLE_PANELS, StatusDistribution, SummaryRow, type Action } from './dashboard-panels';

/**
 * Role dashboards. Every role has the same five parts, so the page always reads the same way:
 *  1. a strip of up to five numbers (KPIs),
 *  2. the main work panel, "Waiting for me" (passed in as `main`),
 *  3. a side rail with short lists for this role,
 *  4. a bottom row of reference panels (status split and metric lists).
 * Each role only lists panel ids and metric labels. The API still decides what the user may see: a panel or metric that
 * the API did not send is left out. Cards in one row have the same height, and lists have a fixed number of slots, so
 * a change in the data never changes the layout.
 */

type Kpi = { panel: string; metric: string; label: string; note: string };
type Blueprint = { kpis: Kpi[]; side: string[]; bottom: string[]; trends: string[] };

const BLUEPRINTS: Record<string, Blueprint> = {
  SYSTEM_ADMIN: {
    kpis: [
      { panel: 'audit-chain', metric: 'Last verification', label: 'Audit chain', note: 'result of the last check' },
      { panel: 'system', metric: 'User accounts', label: 'User accounts', note: 'all accounts' },
      { panel: 'system', metric: 'Failed logins in 24 hours', label: 'Failed logins today', note: 'last 24 hours' },
      { panel: 'executive-overrides', metric: 'Overrides in 90 days', label: 'Overrides in 90 days', note: 'by the CEO' },
      { panel: 'assets', metric: 'Total assets', label: 'Total assets', note: 'in the register' },
    ],
    side: ['audit-activity', 'system'],
    bottom: ['assets', 'software', 'stock'],
    trends: ['audit', 'requests'],
  },
  FINANCE: {
    kpis: [
      { panel: 'finance-approvals', metric: 'Purchases awaiting approval', label: 'Purchases waiting', note: 'waiting for approval' },
      { panel: 'finance-approvals', metric: 'Disposals awaiting approval', label: 'Disposals waiting', note: 'waiting for approval' },
      { panel: 'portfolio', metric: 'Total book value', label: 'Book value', note: 'after depreciation' },
      { panel: 'portfolio', metric: 'PKR purchases this month', label: 'Purchases this month', note: 'this month' },
      { panel: 'portfolio', metric: 'Monthly license spend', label: 'License spend per month', note: 'all subscriptions' },
    ],
    side: ['purchase-exceptions', 'finance-approvals'],
    bottom: ['executive-overrides', 'assets'],
    trends: ['spend', 'requests'],
  },
  IT_ASSET_MANAGER: {
    kpis: [
      { panel: 'request-queue', metric: 'Ready to fulfil', label: 'Ready to fulfil', note: 'approved requests' },
      { panel: 'request-queue', metric: 'Open urgent requests', label: 'Urgent requests', note: 'open now' },
      { panel: 'loans', metric: 'Overdue', label: 'Loans overdue', note: 'pool loans' },
      { panel: 'warranties', metric: 'Expiring in 30 days', label: 'Warranties ending', note: 'in the next 30 days' },
      { panel: 'software', metric: 'Unused seats', label: 'Unused license seats', note: 'across all licenses' },
    ],
    side: ['tickets', 'warranties'],
    bottom: ['assets', 'loans', 'software'],
    trends: ['faults', 'requests'],
  },
  ADMIN_STORE: {
    kpis: [
      { panel: 'stock', metric: 'Lines at or below reorder point', label: 'Below reorder point', note: 'stock lines' },
      { panel: 'stock', metric: 'Adjustments awaiting approval', label: 'Adjustments waiting', note: 'waiting for approval' },
      { panel: 'request-queue', metric: 'Ready to fulfil', label: 'Ready to fulfil', note: 'approved requests' },
      { panel: 'request-queue', metric: 'In fulfilment', label: 'In fulfilment', note: 'started, not finished' },
      { panel: 'assets', metric: 'Total assets', label: 'Total assets', note: 'in the register' },
    ],
    side: ['pantry', 'bulk-issues'],
    bottom: ['stock', 'assets'],
    trends: ['consumption', 'requests'],
  },
  HR: {
    kpis: [
      { panel: 'people', metric: 'Open joiners', label: 'Joiners', note: 'onboarding open' },
      { panel: 'people', metric: 'Open leavers', label: 'Leavers', note: 'clearance open' },
      { panel: 'people', metric: 'Moves in 30 days', label: 'Moves in 30 days', note: 'department moves' },
      { panel: 'people', metric: 'Contracts ending in 30 days', label: 'Contracts ending', note: 'in the next 30 days' },
    ],
    side: ['clearances'],
    bottom: [],
    trends: ['people'],
  },
  MANAGER: {
    kpis: [
      { panel: 'approvals', metric: 'Waiting for a decision', label: 'Waiting for my decision', note: 'approvals' },
      { panel: 'team', metric: 'Items held', label: 'Items on my team', note: 'assigned to the team' },
      { panel: 'team', metric: 'Requests in progress', label: 'Team requests open', note: 'in progress' },
      { panel: 'team', metric: 'Loans due in 7 days', label: 'Team loans due', note: 'in the next 7 days' },
    ],
    side: ['my-loans'],
    bottom: [],
    trends: ['requests'],
  },
  EMPLOYEE: {
    kpis: [
      { panel: 'personal', metric: 'Items held', label: 'Items with me', note: 'assigned to me' },
      { panel: 'personal', metric: 'Open requests', label: 'Open requests', note: 'my requests' },
      { panel: 'personal', metric: 'Active loans', label: 'Loans', note: 'pool loans I hold' },
      { panel: 'personal', metric: 'Software seats', label: 'Software seats', note: 'licenses assigned' },
      { panel: 'personal', metric: 'Unread notifications', label: 'Unread notifications', note: 'in my inbox' },
    ],
    side: ['my-loans'],
    bottom: [],
    trends: [],
  },
};
/** A user with several roles gets the merged plan. Earlier roles come first. */
const PRIORITY = ['SYSTEM_ADMIN', 'FINANCE', 'IT_ASSET_MANAGER', 'ADMIN_STORE', 'HR', 'MANAGER', 'EMPLOYEE'];

function planFor(roleCodes: string[]): Blueprint {
  const known = PRIORITY.filter((c) => roleCodes.includes(c));
  // Without a role we know, show everything the API sent.
  const roles = known.length ? known : ['EMPLOYEE'];
  // The employee plan is the base of everyone, so it only adds the user's own list. Other roles lead.
  const lead = roles.filter((c) => c !== 'EMPLOYEE');
  const used = lead.length ? lead : roles;
  const uniq = <T,>(items: T[], key: (item: T) => string) => [...new Map(items.map((i) => [key(i), i])).values()];
  const personal = lead.length ? BLUEPRINTS.EMPLOYEE.side : [];
  return {
    kpis: uniq(
      used.flatMap((c) => BLUEPRINTS[c].kpis),
      (k) => `${k.panel}/${k.metric}`,
    ).slice(0, 5),
    side: uniq([...used.flatMap((c) => BLUEPRINTS[c].side), ...personal], (x) => x),
    bottom: uniq(
      used.flatMap((c) => BLUEPRINTS[c].bottom),
      (x) => x,
    ),
    trends: uniq(
      used.flatMap((c) => BLUEPRINTS[c].trends),
      (x) => x,
    ),
  };
}

function KpiStrip({ cells }: { cells: { kpi: Kpi; metric: DashboardMetric; panel: DashboardPanel }[] }) {
  if (cells.length === 0) return null;
  const cols = ['', '', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4', 'lg:grid-cols-5'][cells.length];
  return (
    <Card className="mb-4 overflow-hidden">
      <dl className={cn('grid grid-cols-2 gap-px bg-border sm:grid-cols-3', cols)}>
        {cells.map(({ kpi, metric }) => {
          const note = metric.attention ? 'Needs attention' : kpi.note;
          return (
            <div key={`${kpi.panel}/${kpi.metric}`} className="relative flex h-[6.5rem] min-w-0 flex-col justify-between bg-surface px-5 py-4">
              <dt className="truncate text-xs text-fg-muted" title={kpi.label}>
                {kpi.label}
              </dt>
              <dd className="truncate whitespace-nowrap text-[28px] font-semibold leading-8 tracking-tight tnum">
                {metric.href ? (
                  <Link href={metric.href} className="block rounded-control after:absolute after:inset-0 hover:text-accent">
                    <MetricValue metric={metric} />
                  </Link>
                ) : (
                  <MetricValue metric={metric} />
                )}
              </dd>
              <p className={cn('flex items-center gap-1 truncate text-xs', metric.attention ? 'text-warning-fg' : 'text-fg-muted')}>
                {metric.attention && <CircleAlert className="size-3.5 shrink-0" aria-hidden />}
                <span className="truncate">{note}</span>
              </p>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

function Section({ panel, className, children }: { panel: DashboardPanel; className?: string; children: ReactNode }) {
  const Icon: LucideIcon = PANEL_ICON[panel.id] ?? Package;
  return (
    <Card className={cn('flex min-w-0 flex-col overflow-hidden', className)} data-widget={panel.id}>
      <CardHeader className="h-14 shrink-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
            <Icon className="size-4" aria-hidden />
          </span>
          <CardTitle className="truncate">{panel.title}</CardTitle>
        </div>
        {panel.href && (
          <LinkButton href={panel.href} size="sm">
            Open {DESTINATION[panel.id] ?? panel.title.toLowerCase()}
          </LinkButton>
        )}
      </CardHeader>
      {children}
    </Card>
  );
}

const LIST_SLOTS = 4;
const readable = (label: string) => (label === label.toUpperCase() ? label.replaceAll('_', ' ').toLowerCase() : label);

/** Metrics as a list: one line each, fixed height. */
function MetricList({ panel }: { panel: DashboardPanel }) {
  const metrics = (panel.metrics ?? []).slice(0, LIST_SLOTS + 2);
  return (
    <ul className="divide-y divide-border" style={{ minHeight: `${LIST_SLOTS * 2.75}rem` }}>
      {metrics.map((m) => (
        <li key={m.label} className="relative flex h-11 items-center justify-between gap-3 px-4 text-[13px]">
          <span className="flex min-w-0 items-center gap-1.5 text-fg-muted">
            {m.attention && <CircleAlert className="size-3.5 shrink-0 text-warning-fg" aria-label="Needs attention" />}
            <span className="truncate" title={sentenceCase(readable(m.label))}>
              {sentenceCase(readable(m.label))}
            </span>
          </span>
          <span className="shrink-0 whitespace-nowrap font-medium tnum">
            {m.href ? (
              <Link href={m.href} className="rounded-control after:absolute after:inset-0 hover:text-accent">
                <MetricValue metric={m} />
              </Link>
            ) : (
              <MetricValue metric={m} />
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

const ROW_SLOTS = 3;

function RowList({ panel, onAction }: { panel: DashboardPanel; onAction: (a: Action) => void }) {
  const rows = panel.rows ?? [];
  const hasActions = rows.some((r) => r.approval?.canApprove || r.approval?.canOverride);
  return rows.length ? (
    <ul className="divide-y divide-border" style={{ minHeight: `${ROW_SLOTS * 3.5}rem` }}>
      {rows.slice(0, ROW_SLOTS).map((row) => (
        <SummaryRow key={row.id} row={row} onAction={onAction} hasActions={hasActions} />
      ))}
    </ul>
  ) : (
    <div style={{ minHeight: `${ROW_SLOTS * 3.5}rem` }}>
      <p className="flex h-14 items-center px-4 text-[13px] text-fg-muted">{panel.empty ?? 'Nothing to show.'}</p>
    </div>
  );
}

function Body({ panel, onAction }: { panel: DashboardPanel; onAction: (a: Action) => void }) {
  if (panel.id === 'assets' && panel.metrics) return <StatusDistribution metrics={panel.metrics} />;
  // A panel with rows shows its rows; one with only numbers shows them as a list.
  if (panel.rows) return <RowList panel={panel} onAction={onAction} />;
  return <MetricList panel={panel} />;
}

export function RoleDashboard({ panels, roleCodes, main, onDecision }: { panels: DashboardPanel[]; roleCodes: string[]; main: ReactNode; onDecision: () => void }) {
  const [action, setAction] = useState<Action | null>(null);
  const by = new Map(panels.map((p) => [p.id, p]));
  // Panels the user's roles do not list are not shown, even when the API sent them (SRS dashboard table).
  const allowed = new Set(roleCodes.length && !roleCodes.includes('SYSTEM_ADMIN') ? roleCodes.flatMap((c) => ROLE_PANELS[c] ?? []) : by.keys());
  const plan = planFor(roleCodes);
  const visible = (id: string) => (by.has(id) && (allowed.has(id) || roleCodes.includes('SYSTEM_ADMIN') || roleCodes.some((c) => !(c in ROLE_PANELS))) ? by.get(id) : undefined);
  const cells = plan.kpis.flatMap((kpi) => {
    const panel = by.get(kpi.panel);
    const metric = panel?.metrics?.find((m) => m.label === kpi.metric);
    return panel && metric ? [{ kpi, metric, panel }] : [];
  });
  const side = plan.side
    .map(visible)
    .filter((p): p is DashboardPanel => !!p)
    .slice(0, 2);
  const bottom = plan.bottom
    .map(visible)
    .filter((p): p is DashboardPanel => !!p)
    .slice(0, 3);
  const trendData = useQuery({ queryKey: ['dashboard-trends', roleCodes], queryFn: ({ signal }) => dashboardApi.trends(signal), staleTime: 5 * 60_000 });
  const charts = plan.trends.flatMap((id) => trendData.data?.series.find((x) => x.id === id) ?? []).slice(0, 2);
  const bottomCols = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3'][bottom.length];
  return (
    <div className="flex flex-col gap-4">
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
      <KpiStrip cells={cells} />
      <div className={cn('grid items-stretch gap-4', side.length > 0 && 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        <div className="min-w-0 [&>*]:h-full">{main}</div>
        {side.length > 0 && (
          <div className="flex min-w-0 flex-col gap-4 [&>*]:flex-1">
            {side.map((panel) => (
              <Section key={panel.id} panel={panel}>
                <Body panel={panel} onAction={setAction} />
              </Section>
            ))}
          </div>
        )}
      </div>
      {charts.length > 0 && (
        <div className={cn('grid items-stretch gap-4', charts.length > 1 && 'lg:grid-cols-2')}>
          {charts.map((series) => (
            <TrendChart key={series.id} series={series} />
          ))}
        </div>
      )}
      {bottom.length > 0 && (
        <div className={cn('grid items-stretch gap-4 md:grid-cols-2', bottomCols)}>
          {bottom.map((panel) => (
            <Section key={panel.id} panel={panel}>
              <Body panel={panel} onAction={setAction} />
            </Section>
          ))}
        </div>
      )}
    </div>
  );
}
