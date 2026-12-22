'use client';

import { CircleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { DashboardMetric, DashboardPanel, DashboardRow } from '@outfitted/shared';
import { Button, DateText, Skeleton, StatusBadge } from '@/components/ui';
import { LinkButton } from '@/components/ui/button';
import { formatMoney, formatNumber } from '@/lib/format';
import { cn, sentenceCase } from '@/lib/utils';
import { DecisionDialog, type Action } from './dashboard-panels';

/**
 * Executive (Super Admin) overview. Layout rules, so a change in the data never changes the layout:
 * rows of cards stretch to one height, every list has a fixed number of slots, empty slots keep their space,
 * text is one line with an ellipsis (full text in `title`), numbers never wrap and use tabular figures.
 */

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 1 });

type Panels = Record<string, DashboardPanel | undefined>;

function find(panels: Panels, id: string, label: string): DashboardMetric | undefined {
  return panels[id]?.metrics?.find((m) => m.label === label);
}

/** Short text for a metric. Money is compact (PKR 96.4M); the full amount is in `title`. */
function show(m: DashboardMetric | undefined): { text: string; title?: string } {
  if (!m || m.value === null || m.value === undefined) return { text: '—' };
  if (m.format === 'money') {
    const n = Number(m.value);
    return { text: Number.isNaN(n) ? '—' : `PKR ${compact.format(n)}`, title: formatMoney(m.value) };
  }
  if (typeof m.value === 'string') return { text: sentenceCase(m.value.replaceAll('_', ' ').toLowerCase()) };
  return { text: m.format === 'percent' ? `${percent.format(m.value)}%` : formatNumber(m.value) };
}

const BUTTON_TARGETS: Record<string, { label: string; href: string }> = {
  approvals: { label: 'Open approvals', href: '/approvals/all' },
  assets: { label: 'Open assets', href: '/assets' },
  'request-queue': { label: 'Open requests', href: '/requests' },
  loans: { label: 'Open loans', href: '/loans' },
  tickets: { label: 'Open tickets', href: '/tickets' },
  stock: { label: 'Open stock', href: '/stock' },
  software: { label: 'Open licenses', href: '/licenses' },
  'purchase-exceptions': { label: 'Open purchases', href: '/purchases/orders' },
  people: { label: 'Open employees', href: '/employees' },
  'finance-approvals': { label: 'Open approvals', href: '/approvals/all' },
  portfolio: { label: 'Open spend', href: '/purchases/spend' },
  'audit-chain': { label: 'Open audit log', href: '/audit' },
  'audit-activity': { label: 'Open audit log', href: '/audit' },
};

function OpenButton({ id, href }: { id: string; href?: string }) {
  const t = BUTTON_TARGETS[id];
  if (!t) return null;
  return (
    <LinkButton href={href ?? t.href} size="sm" className="shrink-0">
      {t.label}
    </LinkButton>
  );
}

function CardShell({ title, id, href, children, className }: { title: string; id: string; href?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface', className)} data-widget={id} aria-label={title}>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <h2 className="min-w-0 truncate text-sm font-semibold" title={title}>
          {title}
        </h2>
        <OpenButton id={id} href={href} />
      </header>
      {children}
    </section>
  );
}

function Value({ loading, children, className }: { loading?: boolean; children: React.ReactNode; className?: string }) {
  if (loading) return <Skeleton className="mt-1 h-6 w-16" />;
  return <div className={cn('mt-0.5 h-7 truncate whitespace-nowrap text-xl font-semibold leading-7 tracking-tight tnum', className)}>{children}</div>;
}

function Tile({ label, metric, loading }: { label?: string; metric?: DashboardMetric; loading?: boolean }) {
  const v = show(metric);
  const text = label ?? (metric ? sentenceCase(metric.label) : '');
  return (
    <div className="relative h-16 min-w-0 px-4 py-2.5" aria-hidden={!metric && !loading ? true : undefined}>
      <div className="flex h-4 items-center gap-1 text-[11.5px] text-fg-muted" title={text}>
        {metric?.attention && <CircleAlert className="size-3 shrink-0 text-warning-fg" aria-label="Needs attention" />}
        <span className="truncate">{text}</span>
      </div>
      {metric || loading ? (
        <Value loading={loading} className={metric?.attention ? 'text-danger-fg' : undefined}>
          {metric?.href ? (
            <Link href={metric.href} title={v.title} className="rounded-control after:absolute after:inset-0 hover:text-accent">
              {v.text}
            </Link>
          ) : (
            <span title={v.title}>{v.text}</span>
          )}
        </Value>
      ) : (
        <div className="h-7" />
      )}
    </div>
  );
}

/** A card with exactly four tile slots (two rows of two). Unused slots stay empty. */
function MetricCard({ panelId, title, metrics, loading, href }: { panelId: string; title: string; metrics: (DashboardMetric | undefined)[]; loading?: boolean; href?: string }) {
  return (
    <CardShell id={panelId} title={title} href={href}>
      <div className="grid flex-1 grid-cols-2 content-start">
        {Array.from({ length: 4 }, (_, i) => (
          <Tile key={i} metric={metrics[i]} loading={loading} />
        ))}
      </div>
    </CardShell>
  );
}

const DOT = { danger: 'bg-danger', warning: 'bg-warning-fg' };

function AttentionCard({ panels, loading }: { panels: DashboardPanel[]; loading?: boolean }) {
  const items = panels.flatMap((p) => (p.metrics ?? []).filter((m) => m.attention).map((m) => ({ m, p })));
  const slots = 7;
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface" aria-label="Needs your attention">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4">
        <h2 className="text-sm font-semibold">Needs your attention</h2>
      </header>
      <ul>
        {Array.from({ length: slots }, (_, i) => {
          const it = items[i];
          const empty = !it;
          const first = i === 0 && empty && !loading;
          return (
            <li key={i} className={cn('flex h-10 items-center gap-2.5 px-4 text-[13px]', it && i > 0 && 'border-t border-border')} aria-hidden={empty && !first ? true : undefined}>
              {it ? (
                <>
                  <span className={cn('size-2 shrink-0 rounded-full', DOT.warning)} aria-hidden />
                  <Link href={it.m.href ?? it.p.href ?? '#'} title={it.m.label} className="min-w-0 flex-1 truncate rounded-control font-medium hover:text-accent">
                    {sentenceCase(it.m.label)}
                  </Link>
                  <span className="shrink-0 whitespace-nowrap text-fg-muted tnum">{show(it.m).text}</span>
                </>
              ) : first ? (
                <>
                  <span className="size-2 shrink-0 rounded-full bg-success-fg" aria-hidden />
                  <span className="text-fg-muted">Nothing needs attention.</span>
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DecisionsCard({ panel, loading, onAction }: { panel?: DashboardPanel; loading?: boolean; onAction: (a: Action) => void }) {
  const rows: DashboardRow[] = panel?.rows ?? [];
  const slots = 5;
  return (
    <CardShell id="approvals" title="Waiting for a decision" href={panel?.href} className="lg:col-span-2">
      <ul>
        {Array.from({ length: slots }, (_, i) => {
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
                </>
              ) : first ? (
                <span className="text-fg-muted">{panel?.empty ?? 'No approvals are waiting.'}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </CardShell>
  );
}

function KpiBar({ panels, loading }: { panels: Panels; loading?: boolean }) {
  const waiting = find(panels, 'approvals', 'Waiting for a decision');
  const overdue = find(panels, 'loans', 'Overdue');
  const urgent = find(panels, 'request-queue', 'Open urgent requests');
  const book = find(panels, 'portfolio', 'Total book value');
  const lic = find(panels, 'portfolio', 'Monthly license spend');
  const audit = find(panels, 'audit-chain', 'Last verification');
  const items: { label: string; m?: DashboardMetric; tone?: 'danger' | 'warning' | 'success'; sub: string }[] = [
    { label: 'Waiting for you', m: waiting, tone: Number(waiting?.value) > 0 ? 'warning' : 'success', sub: 'approvals' },
    { label: 'Overdue loans', m: overdue, tone: Number(overdue?.value) > 0 ? 'danger' : 'success', sub: 'pool items' },
    { label: 'Urgent requests', m: urgent, tone: Number(urgent?.value) > 0 ? 'danger' : 'success', sub: 'open' },
    { label: 'Book value', m: book, sub: 'after depreciation' },
    { label: 'License spend', m: lic, sub: 'per month' },
    { label: 'Audit chain', m: audit, tone: audit?.value === 'VERIFIED' ? 'success' : audit ? 'warning' : undefined, sub: 'last check' },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
      {items.map((it) => {
        const v = show(it.m);
        return (
          <div key={it.label} className="relative h-[5.75rem] min-w-0 bg-surface px-4 py-3">
            <dt className="flex items-center gap-1.5 text-[11.5px] text-fg-muted">
              <span
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  it.tone === 'danger' ? 'bg-danger' : it.tone === 'warning' ? 'bg-warning-fg' : it.tone === 'success' ? 'bg-success-fg' : 'bg-transparent',
                )}
                aria-hidden
              />
              <span className="truncate">{it.label}</span>
            </dt>
            <dd className="mt-1 h-[1.875rem] truncate whitespace-nowrap text-[22px] font-semibold leading-[1.875rem] tracking-tight tnum">
              {loading ? (
                <Skeleton className="h-6 w-20" />
              ) : it.m?.href ? (
                <Link href={it.m.href} title={v.title} className="rounded-control after:absolute after:inset-0 hover:text-accent">
                  {v.text}
                </Link>
              ) : (
                <span title={v.title}>{v.text}</span>
              )}
            </dd>
            <p className="truncate text-[11.5px] text-fg-muted">{it.sub}</p>
          </div>
        );
      })}
    </dl>
  );
}

function PortfolioCard({ panel, loading }: { panel?: DashboardPanel; loading?: boolean }) {
  const labels = ['Total book value', 'Monthly license spend', 'PKR purchases this month'];
  return (
    <CardShell id="portfolio" title="Portfolio value and spend" href={panel?.href} className="lg:col-span-2">
      <div className="grid flex-1 grid-cols-1 content-start sm:grid-cols-3">
        {labels.map((l) => {
          const m = panel?.metrics?.find((x) => x.label === l);
          const v = show(m);
          return (
            <div key={l} className="relative h-32 min-w-0 border-border px-4 py-4 sm:border-l sm:first:border-l-0">
              <div className="truncate text-xs text-fg-muted" title={l}>
                {l}
              </div>
              {loading ? (
                <Skeleton className="mt-2 h-8 w-28" />
              ) : (
                <div className="mt-1.5 h-10 truncate whitespace-nowrap text-3xl font-semibold leading-10 tracking-tight tnum">
                  {m?.href ? (
                    <Link href={m.href} title={v.title} className="rounded-control after:absolute after:inset-0 hover:text-accent">
                      {v.text}
                    </Link>
                  ) : (
                    <span title={v.title}>{v.text}</span>
                  )}
                </div>
              )}
              {v.title && <div className="mt-1 truncate text-xs text-fg-muted tnum">{v.title}</div>}
            </div>
          );
        })}
      </div>
    </CardShell>
  );
}

const ASSET_SLOTS = 7;

function AssetsCard({ panel, warranty, loading }: { panel?: DashboardPanel; warranty?: DashboardMetric; loading?: boolean }) {
  const [total, ...statuses] = panel?.metrics ?? [];
  const sorted = [...statuses].sort((a, b) => Number(b.value) - Number(a.value)).slice(0, ASSET_SLOTS);
  const max = Math.max(1, ...sorted.map((m) => Number(m.value)));
  return (
    <CardShell id="assets" title="Asset status" href={panel?.href}>
      <div className="flex flex-1 flex-col px-4 pb-3">
        <div className="flex h-11 items-center justify-between border-b border-border text-[13px]">
          <span className="text-fg-muted">Total assets</span>
          <b className="text-xl tnum">{loading ? '—' : show(total).text}</b>
        </div>
        <ul className="flex flex-1 flex-col justify-between py-1">
          {Array.from({ length: ASSET_SLOTS }, (_, i) => {
            const m = sorted[i];
            return (
              <li key={m?.label ?? i} className="grid h-8 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_3.25rem] items-center gap-3 text-[13px]" aria-hidden={m ? undefined : true}>
                {m ? (
                  <>
                    {m.href ? (
                      <Link href={m.href} title={sentenceCase(m.label)} className="truncate rounded-control hover:text-accent hover:underline">
                        {sentenceCase(m.label)}
                      </Link>
                    ) : (
                      <span className="truncate">{sentenceCase(m.label)}</span>
                    )}
                    <span className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <span className="block h-full rounded-full bg-accent" style={{ width: `${(Number(m.value) / max) * 100}%` }} />
                    </span>
                    <span className="text-right tnum">{show(m).text}</span>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="flex h-9 items-center justify-between border-t border-border text-[13px]">
          <span className="truncate text-fg-muted">Warranties ending in 30 days</span>
          <span className="tnum">{show(warranty).text}</span>
        </div>
      </div>
    </CardShell>
  );
}

function GovernanceCards({ panels, loading }: { panels: Panels; loading?: boolean }) {
  const verification = find(panels, 'audit-chain', 'Last verification');
  const failed = find(panels, 'system', 'Failed logins in 24 hours');
  const users = find(panels, 'system', 'User accounts');
  const overrides = find(panels, 'executive-overrides', 'Overrides in 90 days');
  const jobs = panels.system?.rows ?? [];
  const failedJobs = jobs.filter((r) => r.status && r.status !== 'SUCCEEDED' && r.status !== 'SUCCESS').length;
  const activity = panels['audit-activity']?.rows ?? [];
  const lines: { label: string; node: React.ReactNode }[] = [
    { label: 'Last verification', node: verification ? <StatusBadge value={String(verification.value)} /> : <span>—</span> },
    { label: 'Failed logins in 24 hours', node: <span className={cn(failed?.attention && 'text-danger-fg')}>{show(failed).text}</span> },
    { label: 'User accounts', node: <span>{show(users).text}</span> },
    { label: 'Executive overrides in 90 days', node: <span>{show(overrides).text}</span> },
    {
      label: 'Latest job runs',
      node: jobs.length === 0 ? <span>—</span> : failedJobs === 0 ? <span className="text-success-fg">All succeeded</span> : <span className="text-danger-fg">{failedJobs} not succeeded</span>,
    },
  ];
  return (
    <>
      <CardShell id="audit-chain" title="Audit chain and system" href={panels['audit-chain']?.href}>
        <ul>
          {lines.map((l) => (
            <li key={l.label} className="flex h-11 items-center justify-between gap-3 border-t border-border px-4 text-[13px] first:border-t-0">
              <span className="min-w-0 truncate text-fg-muted">{l.label}</span>
              <b className="shrink-0 whitespace-nowrap font-medium tnum">{loading ? '—' : l.node}</b>
            </li>
          ))}
        </ul>
      </CardShell>
      <CardShell id="audit-activity" title="Recent audit activity" href={panels['audit-activity']?.href} className="lg:col-span-2">
        <ul>
          {Array.from({ length: 5 }, (_, i) => {
            const r = activity[i];
            return (
              <li key={r?.id ?? i} className={cn('flex h-11 items-center gap-3 px-4 text-[13px]', r && i > 0 && 'border-t border-border')} aria-hidden={r ? undefined : true}>
                {r ? (
                  <>
                    <div className="min-w-0 flex-1">
                      {r.href ? (
                        <Link href={r.href} title={r.label} className="block truncate rounded-control font-medium hover:text-accent hover:underline">
                          {sentenceCase(r.label)}
                        </Link>
                      ) : (
                        <span className="block truncate font-medium">{sentenceCase(r.label)}</span>
                      )}
                      <p className="truncate text-xs text-fg-muted">{r.detail}</p>
                    </div>
                    {r.date && <DateText value={r.date} withTime className="shrink-0 text-xs text-fg-muted" />}
                    {r.status && <StatusBadge value={r.status} />}
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardShell>
    </>
  );
}

function Band({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mt-7 mb-2.5 flex items-baseline gap-2.5">
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      <span className="truncate text-[13px] text-fg-muted">{hint}</span>
    </div>
  );
}

export function ExecutiveDashboard({ panels, loading, onDecision }: { panels: DashboardPanel[]; loading?: boolean; onDecision: () => void }) {
  const [action, setAction] = useState<Action | null>(null);
  const by: Panels = Object.fromEntries(panels.map((p) => [p.id, p]));
  const m = (id: string, label: string) => find(by, id, label);
  const pick = (id: string, labels: string[]) => labels.map((l) => m(id, l));
  return (
    <div data-executive>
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

      <Band title="Act today" hint="Decisions and risks" />
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <DecisionsCard panel={by.approvals} loading={loading} onAction={setAction} />
        <AttentionCard panels={panels} loading={loading} />
      </div>

      <Band title="Money" hint="Value, spend and approval speed" />
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <PortfolioCard panel={by.portfolio} loading={loading} />
        <MetricCard panelId="finance-approvals" title="Approval turnaround" loading={loading} metrics={[...(by['finance-approvals']?.metrics ?? [])].slice(0, 4)} />
      </div>

      <Band title="Operations" hint="Supply and service" />
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <AssetsCard panel={by.assets} warranty={m('warranties', 'Expiring in 30 days')} loading={loading} />
        <div className="grid h-full auto-rows-fr grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:col-span-2">
          <MetricCard panelId="request-queue" title="Request queue" loading={loading} href={by['request-queue']?.href} metrics={(by['request-queue']?.metrics ?? []).slice(0, 4)} />
          <MetricCard panelId="loans" title="Pool loans" loading={loading} href={by.loans?.href} metrics={(by.loans?.metrics ?? []).slice(0, 4)} />
          <MetricCard panelId="tickets" title="Open tickets" loading={loading} href={by.tickets?.href} metrics={(by.tickets?.metrics ?? []).slice(0, 4)} />
          <MetricCard panelId="stock" title="Stock" loading={loading} href={by.stock?.href} metrics={(by.stock?.metrics ?? []).slice(0, 4)} />
        </div>
      </div>

      <Band title="People, licenses and purchases" hint="Context for planning" />
      <div className="grid items-stretch gap-4 md:grid-cols-2 lg:grid-cols-3">
        <MetricCard panelId="software" title="Software licenses" loading={loading} href={by.software?.href} metrics={(by.software?.metrics ?? []).slice(0, 4)} />
        <MetricCard
          panelId="purchase-exceptions"
          title="Purchase exceptions"
          loading={loading}
          href={by['purchase-exceptions']?.href}
          metrics={(by['purchase-exceptions']?.metrics ?? []).slice(0, 4)}
        />
        <MetricCard
          panelId="people"
          title="People"
          loading={loading}
          href={by.people?.href}
          metrics={pick('people', ['Open joiners', 'Open leavers', 'Moves in 30 days', 'Contracts ending in 30 days'])}
        />
      </div>

      <Band title="Governance" hint="Proof that the record is sound" />
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <GovernanceCards panels={by} loading={loading} />
      </div>
    </div>
  );
}
