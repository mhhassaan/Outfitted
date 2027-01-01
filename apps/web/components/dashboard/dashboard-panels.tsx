'use client';

import { useQuery } from '@tanstack/react-query';
import { MetaLine } from '@/components/ui/meta-line';
import {
  Activity,
  ArrowLeftRight,
  Banknote,
  Boxes,
  CalendarClock,
  CircleAlert,
  ClipboardCheck,
  Coffee,
  DoorOpen,
  Gavel,
  History,
  Landmark,
  ListTodo,
  ShieldCheck,
  TriangleAlert,
  User,
  Users,
  Wrench,
  KeyRound,
  PackageOpen,
  Package,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import type { DashboardMetric, DashboardPanel, DashboardRow } from '@outfitted/shared';
import { ApproveDialog, OverrideDialog } from '@/components/approvals/dialogs';
import { Button, Card, CardHeader, CardTitle, DateText, Dialog, ErrorState, LinkButton, Skeleton, StatusBadge, Tabs } from '@/components/ui';
import { api } from '@/lib/api/client';
import { formatMoney, formatMoneyCompact, formatNumber } from '@/lib/format';
import { cn, sentenceCase } from '@/lib/utils';

const percent = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 1 });

export type Action = { row: DashboardRow; kind: 'approve' | 'override' };
type OverrideStep = { id: string; stepOrder: number; status: string; approver: { name: string } };

export function MetricValue({ metric }: { metric: DashboardMetric }) {
  if (metric.format === 'status' && typeof metric.value === 'string') return <StatusBadge value={metric.value} />;
  if (metric.format === 'money') {
    // Short text so a big amount never clips; the exact amount is the tooltip.
    return (
      <span className="tnum whitespace-nowrap" title={formatMoney(metric.value as string | number)}>
        {formatMoneyCompact(metric.value as string | number)}
      </span>
    );
  }
  if (metric.value === null) return <span aria-label="No decisions in this period">—</span>;
  if (typeof metric.value === 'string') return metric.value;
  return metric.format === 'percent' ? `${percent.format(metric.value)}%` : formatNumber(metric.value);
}

function MetricTile({ metric, single }: { metric: DashboardMetric; single?: boolean }) {
  return (
    <div className="relative min-w-0 bg-surface">
      <div className={cn('flex flex-col justify-center gap-1 px-4', single ? 'h-[4.5rem]' : 'h-[6rem]')}>
        <dt className={cn('flex items-start gap-1.5 text-xs leading-4 text-fg-muted', single ? 'h-4' : 'h-8')}>
          {metric.attention && <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-fg" aria-label="Needs attention" />}
          <span className="line-clamp-2" title={sentenceCase(metric.label)}>
            {sentenceCase(metric.label)}
          </span>
        </dt>
        <dd className="truncate whitespace-nowrap text-xl font-semibold leading-7 tracking-tight tnum sm:text-2xl">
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

export function StatusDistribution({ metrics }: { metrics: DashboardMetric[] }) {
  const [total, ...statuses] = metrics;
  if (!total) return null;
  const max = Math.max(1, ...statuses.map((metric) => Number(metric.value)));
  return (
    <div className="px-4 py-3">
      <dl className="mb-2 flex h-9 items-center justify-between border-b border-border pb-2">
        <dt className="text-[13px] text-fg-muted">{total.label}</dt>
        <dd className="text-xl font-semibold tnum">
          <MetricValue metric={total} />
        </dd>
      </dl>
      {statuses.length === 0 ? (
        <p className="py-1 text-[13px] text-fg-muted">No assets to show.</p>
      ) : (
        <ul className="min-h-[14rem]">
          {statuses.map((metric) => (
            <li key={metric.label} className="grid h-7 grid-cols-[minmax(7rem,1fr)_minmax(0,2fr)_4ch] items-center gap-3 whitespace-nowrap text-[13px]">
              {metric.href ? (
                <Link href={metric.href} className="rounded-control hover:text-accent hover:underline">
                  {sentenceCase(metric.label === metric.label.toUpperCase() ? metric.label.replaceAll('_', ' ').toLowerCase() : metric.label)}
                </Link>
              ) : (
                <span>{sentenceCase(metric.label === metric.label.toUpperCase() ? metric.label.replaceAll('_', ' ').toLowerCase() : metric.label)}</span>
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

export function SummaryRow({ row, onAction, hasActions }: { row: DashboardRow; onAction: (action: Action) => void; hasActions: boolean }) {
  return (
    <li className="flex h-14 items-center gap-3 px-4 text-[13px]">
      <div className="min-w-0 flex-1">
        {row.href ? (
          <Link href={row.href} className="block truncate rounded-control font-medium hover:text-accent hover:underline">
            {row.label}
          </Link>
        ) : (
          <span className="block truncate font-medium">{row.label}</span>
        )}
        {row.detail && <MetaLine text={row.detail} className="mt-0.5" />}
      </div>
      {row.date !== undefined && <DateText value={row.date} className="w-20 shrink-0 whitespace-nowrap text-right text-xs text-fg-muted" />}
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
    </li>
  );
}

/** What the "Open" button of a panel leads to, in one or two words. */
export const DESTINATION: Record<string, string> = {
  approvals: 'approvals',
  'finance-approvals': 'approvals',
  personal: 'my items',
  'my-loans': 'my loans',
  portfolio: 'assets',
  assets: 'assets',
  warranties: 'assets',
  'request-queue': 'queue',
  tickets: 'tickets',
  loans: 'loans',
  software: 'licenses',
  stock: 'stock',
  pantry: 'pantries',
  'bulk-issues': 'movements',
  'purchase-exceptions': 'purchases',
  people: 'employees',
  clearances: 'clearances',
  team: 'team',
  'executive-overrides': 'audit log',
  'audit-chain': 'verification',
  system: 'status',
  'audit-activity': 'audit log',
};

/** Most urgent first: things that wait for a decision, then work in progress, then reference numbers, then oversight. */
const ORDER = [
  'personal',
  'approvals',
  'finance-approvals',
  'request-queue',
  'tickets',
  'purchase-exceptions',
  'clearances',
  'loans',
  'my-loans',
  'people',
  'team',
  'warranties',
  'software',
  'stock',
  'pantry',
  'bulk-issues',
  'assets',
  'portfolio',
  'executive-overrides',
  'audit-chain',
  'system',
  'audit-activity',
];
const WIDE = new Set(['personal', 'approvals']);

/** One icon per card, so a card is known at a glance. */
export const PANEL_ICON: Record<string, LucideIcon> = {
  personal: User,
  'my-loans': ArrowLeftRight,
  approvals: ClipboardCheck,
  'finance-approvals': ClipboardCheck,
  'request-queue': ListTodo,
  tickets: Wrench,
  loans: ArrowLeftRight,
  clearances: DoorOpen,
  people: Users,
  team: Users,
  warranties: CalendarClock,
  software: KeyRound,
  stock: Boxes,
  pantry: Coffee,
  'bulk-issues': PackageOpen,
  assets: Package,
  portfolio: Landmark,
  'purchase-exceptions': TriangleAlert,
  'executive-overrides': Gavel,
  'audit-chain': ShieldCheck,
  system: Activity,
  'audit-activity': History,
};

/** Tabs of a long dashboard: cards that belong together share a tab. */
const GROUPS: { id: string; label: string; icon: LucideIcon; panels: string[] }[] = [
  { id: 'work', label: 'My work', icon: ClipboardCheck, panels: ['personal', 'my-loans', 'approvals', 'finance-approvals'] },
  { id: 'operations', label: 'Operations', icon: Wrench, panels: ['request-queue', 'tickets', 'loans'] },
  { id: 'inventory', label: 'Inventory', icon: Package, panels: ['assets', 'warranties', 'software', 'stock', 'pantry', 'bulk-issues'] },
  { id: 'people', label: 'People', icon: Users, panels: ['people', 'clearances', 'team'] },
  { id: 'finance', label: 'Finance', icon: Banknote, panels: ['portfolio', 'purchase-exceptions', 'executive-overrides'] },
  { id: 'system', label: 'System and audit', icon: ShieldAlert, panels: ['system', 'audit-chain', 'audit-activity'] },
];
/** From this many cards on, a dashboard uses tabs. */
const TAB_FROM = 5;
export const ROW_SLOTS = 3;

/** Panels each role sees, from the SRS dashboard table (section 4, "Dashboard widgets per role"). A user with several roles sees the union. */
export const ROLE_PANELS: Record<string, string[]> = {
  EMPLOYEE: ['personal', 'my-loans'],
  MANAGER: ['team', 'approvals'],
  HR: ['people', 'clearances'],
  IT_ASSET_MANAGER: ['assets', 'request-queue', 'tickets', 'loans', 'warranties', 'software'],
  ADMIN_STORE: ['assets', 'request-queue', 'stock', 'pantry', 'bulk-issues'],
  FINANCE: ['portfolio', 'finance-approvals', 'purchase-exceptions', 'approvals'],
};

/** Keeps only the panels the SRS lists for the user's roles. Unknown roles and System Admin keep everything the API sent. */
export function panelsForRoles(panels: DashboardPanel[], roleCodes: string[]): DashboardPanel[] {
  if (roleCodes.length === 0 || roleCodes.includes('SYSTEM_ADMIN') || roleCodes.some((c) => !(c in ROLE_PANELS))) return panels;
  const allowed = new Set(roleCodes.flatMap((c) => ROLE_PANELS[c] ?? []));
  return panels.filter((p) => allowed.has(p.id));
}

export function orderPanels(panels: DashboardPanel[]): DashboardPanel[] {
  const rank = (id: string) => {
    const i = ORDER.indexOf(id);
    return i === -1 ? ORDER.length : i;
  };
  const sorted = [...panels].sort((a, b) => rank(a.id) - rank(b.id));
  return [...sorted.filter((p) => WIDE.has(p.id)), ...sorted.filter((p) => !WIDE.has(p.id))];
}

function OpenButton({ panel }: { panel: DashboardPanel }) {
  if (!panel.href) return null;
  return (
    <LinkButton href={panel.href} size="sm">
      Open {DESTINATION[panel.id] ?? panel.title.toLowerCase()}
    </LinkButton>
  );
}

function OverviewPanel({ panel, onAction, span }: { panel: DashboardPanel; onAction: (action: Action) => void; span: boolean }) {
  const wide = WIDE.has(panel.id) || span;
  const count = panel.metrics?.length ?? 0;
  const cols = wide ? (count === 5 ? 5 : Math.min(count, 4) || 4) : Math.min(count, 2) || 2;
  const filler = panel.id === 'assets' || count === 0 ? 0 : (cols - (count % cols)) % cols;
  const gridCols = cols === 1 ? 'grid-cols-1' : cols === 3 ? 'grid-cols-2 lg:grid-cols-3' : cols === 5 ? 'grid-cols-2 lg:grid-cols-5' : cols === 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2';
  return (
    <Card className={cn('flex h-full min-w-0 flex-col overflow-hidden', wide && 'md:col-span-2')} data-widget={panel.id}>
      <CardHeader className="h-14 shrink-0">
        <div className="flex min-w-0 items-center gap-2.5">
          {(() => {
            const Icon = PANEL_ICON[panel.id] ?? Package;
            return (
              <span className="flex size-7 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
                <Icon className="size-4" aria-hidden />
              </span>
            );
          })()}
          <CardTitle className="truncate">{panel.title}</CardTitle>
        </div>
        <OpenButton panel={panel} />
      </CardHeader>
      {panel.metrics &&
        panel.metrics.length > 0 &&
        (panel.id === 'assets' ? (
          <StatusDistribution metrics={panel.metrics} />
        ) : (
          <dl className={cn('grid gap-px bg-border', gridCols)}>
            {panel.metrics.map((metric) => (
              <MetricTile key={metric.label} metric={metric} single={count === 1} />
            ))}
            {Array.from({ length: filler }, (_, i) => (
              <div key={`filler-${i}`} aria-hidden className="bg-surface" />
            ))}
          </dl>
        ))}
      {panel.rows && (
        <div className={cn('flex-1', panel.metrics?.length && 'border-t border-border')}>
          {panel.rows.length ? (
            <ul className="divide-y divide-border" style={{ minHeight: `${ROW_SLOTS * 3.5}rem` }}>
              {panel.rows.map((row) => (
                <SummaryRow key={row.id} row={row} onAction={onAction} hasActions={!!panel.rows?.some((r) => r.approval?.canApprove || r.approval?.canOverride)} />
              ))}
            </ul>
          ) : (
            <p className="flex h-14 items-center px-4 text-[13px] text-fg-muted">{panel.empty}</p>
          )}
        </div>
      )}
    </Card>
  );
}

/** Same frame as a real panel, so the page does not move when data arrives. */
export function DashboardSkeleton() {
  const panel = (key: string, wide: boolean) => (
    <Card key={key} className={cn('flex h-full min-w-0 flex-col overflow-hidden', wide && 'md:col-span-2')}>
      <CardHeader className="h-14 shrink-0">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-24" />
      </CardHeader>
      <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex h-[6rem] flex-col justify-center gap-2 bg-surface px-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="flex-1 border-t border-border" style={{ minHeight: `${ROW_SLOTS * 3.5}rem` }} />
    </Card>
  );
  return (
    <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading dashboard">
      {panel('a', true)}
      {panel('b', false)}
      {panel('c', false)}
      {panel('d', false)}
      {panel('e', false)}
    </div>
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

function PanelGrid({ panels, onAction, lead }: { panels: DashboardPanel[]; onAction: (action: Action) => void; lead?: ReactNode }) {
  // A last panel on its own would leave a hole beside it, so it takes the full width.
  const oddLast = panels.filter((p) => !WIDE.has(p.id)).length % 2 === 1;
  const grid = (
    <div className="grid content-start gap-4 md:grid-cols-2">
      {panels.map((panel, i) => (
        <OverviewPanel key={panel.id} panel={panel} onAction={onAction} span={oddLast && i === panels.length - 1} />
      ))}
    </div>
  );
  if (!lead) return grid;
  // The lead card (Waiting for me) is one of the cards: same top edge, same frame. From 1536 px it stands in its own column.
  return (
    <div className={cn('flex flex-col gap-4', panels.length > 0 && '2xl:grid 2xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]')}>
      <div className="min-w-0 [&>*]:h-full">{lead}</div>
      {panels.length > 0 && grid}
    </div>
  );
}

export function DashboardPanels({ panels, roleCodes = [], lead, onDecision }: { panels: DashboardPanel[]; roleCodes?: string[]; lead?: ReactNode; onDecision: () => void }) {
  const [action, setAction] = useState<Action | null>(null);
  const ordered = orderPanels(panelsForRoles(panels, roleCodes));
  const base = GROUPS.map((g) => ({ ...g, items: ordered.filter((p) => g.panels.includes(p.id)) }));
  // With a lead card, "My work" always exists: it holds the lead card and the user's own cards.
  const groups = base.filter((g) => g.items.length > 0 || (lead && g.id === 'work'));
  const grouped = new Set(groups.flatMap((g) => g.items.map((p) => p.id)));
  const rest = ordered.filter((p) => !grouped.has(p.id));
  const tabbed = ordered.length + (lead ? 1 : 0) >= TAB_FROM && groups.length >= 2;
  const [tab, setTab] = useState<string | undefined>(undefined);
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted) setTab(wanted);
  }, []);
  const active = groups.some((g) => g.id === tab) ? (tab as string) : groups[0]?.id;
  const choose = (value: string) => {
    setTab(value);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', value);
    window.history.replaceState(null, '', url);
  };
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
      {tabbed ? (
        <Tabs
          value={active}
          onValueChange={choose}
          items={groups.map((g, i) => ({
            value: g.id,
            label: (
              <span className="flex items-center gap-1.5">
                <g.icon className="size-4" aria-hidden />
                {g.label}
              </span>
            ),
            content: <PanelGrid panels={i === groups.length - 1 ? [...g.items, ...rest] : g.items} onAction={setAction} lead={g.id === 'work' ? lead : undefined} />,
          }))}
        />
      ) : (
        <PanelGrid panels={ordered} onAction={setAction} lead={lead} />
      )}
    </>
  );
}
