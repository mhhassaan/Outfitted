import { Injectable } from '@nestjs/common';
import type { DashboardPanel, DashboardResponse, TrendsResponse } from '@outfitted/shared';
import { ApprovalQueries } from '../approvals/approval-queries.service';
import { scopeFor } from '../auth/scope';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { type DashboardContext, dashboardContext, PREVIEW } from './dashboard-context';
import { DashboardFinance } from './dashboard-finance';
import { DashboardOperations } from './dashboard-operations';
import { DashboardPeople } from './dashboard-people';
import { DashboardTrends } from './dashboard-trends';

// Short, so dashboard figures stay close to the reports (US-CEO-01 "live figures that match the reports").
const CACHE_MS = 10_000;
const CACHE_CAPACITY = 500;

type Entry = { data: Promise<DashboardResponse>; expiresAt: number };

@Injectable()
export class DashboardService {
  private readonly cache = new Map<string, Entry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly approvals: ApprovalQueries,
    private readonly people: DashboardPeople,
    private readonly operations: DashboardOperations,
    private readonly finance: DashboardFinance,
    private readonly trendCharts: DashboardTrends,
  ) {}

  async trends(principal: Principal): Promise<TrendsResponse> {
    const ctx = dashboardContext(principal, this.clock.now());
    return { asOf: ctx.now.toISOString(), series: await this.trendCharts.forCaller(ctx) };
  }

  async forCaller(principal: Principal): Promise<DashboardResponse> {
    const ctx = dashboardContext(principal, this.clock.now());
    const [overview, approvals, personal] = await Promise.all([this.overview(ctx), this.pendingApprovals(ctx), this.people.personal(ctx)]);
    return { ...overview, panels: [personal[0], ...approvals, ...personal.slice(1), ...overview.panels] };
  }

  // Approval rows stay live so a decision immediately disappears from the dashboard.
  private overview(ctx: DashboardContext): Promise<DashboardResponse> {
    const { principal, now } = ctx;
    const grants = [...principal.permissions].sort().map((code) => [code, scopeFor(principal, code)]);
    const key = JSON.stringify([principal.userId, grants, [...(principal.roleCodes ?? [])].sort()]);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > now.getTime()) return cached.data;
    this.cache.delete(key);
    if (this.cache.size >= CACHE_CAPACITY) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }

    const entry = {
      expiresAt: now.getTime() + CACHE_MS,
      data: this.collect(ctx).catch((error: unknown) => {
        if (this.cache.get(key) === entry) this.cache.delete(key);
        throw error;
      }),
    };
    this.cache.set(key, entry);
    return entry.data;
  }

  private async collect(ctx: DashboardContext): Promise<DashboardResponse> {
    const panels = await Promise.all([
      this.people.team(ctx),
      this.people.employeeEvents(ctx),
      this.operations.assets(ctx),
      this.operations.requests(ctx),
      this.operations.ticketsAndLoans(ctx),
      this.operations.licenses(ctx),
      this.operations.stock(ctx),
      this.finance.values(ctx),
      this.finance.approvals(ctx),
      this.finance.exceptions(ctx),
      this.finance.overrides(ctx),
      this.system(ctx),
    ]);
    return { asOf: ctx.now.toISOString(), panels: panels.flat() };
  }

  private async pendingApprovals(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const executive = scopeFor(ctx.principal, 'approvals.decide.any') === 'ALL';
    if (!executive && !ctx.has('requests.approve')) return [];
    const page = await this.approvals.inbox({ page: '1', pageSize: String(PREVIEW), ...(executive ? { 'filter[all]': 'true' } : {}) }, ctx.principal);
    return [
      {
        id: 'approvals',
        title: executive ? 'All pending approvals' : 'Pending approvals for me',
        href: executive ? '/approvals/all' : '/approvals',
        metrics: [{ label: 'Waiting for a decision', value: page.total }],
        rows: page.items.map((row) => {
          const subject = (row.subject ?? {}) as { requester?: { name?: string }; number?: string | number; link?: string };
          const requester = 'requester' in subject ? subject.requester?.name : undefined;
          const label = row.subjectType.toLowerCase().replaceAll('_', ' ');
          return {
            id: row.id,
            label: 'number' in subject && subject.number != null ? `${label} ${subject.number}` : label,
            detail: [requester, row.waitingDays === 0 ? 'Today' : `${row.waitingDays} working ${row.waitingDays === 1 ? 'day' : 'days'}`].filter(Boolean).join(' · '),
            href: 'link' in subject ? (subject.link ?? undefined) : undefined,
            status: row.status,
            ...(executive && 'requester' in subject
              ? {
                  approval: {
                    subjectType: row.subjectType,
                    requester,
                    canApprove: !row.isOwnRequest,
                    canOverride: !row.isOwnRequest && ctx.has('approvals.override'),
                  },
                }
              : {}),
          };
        }),
        empty: 'No approvals are waiting.',
      },
    ];
  }

  private async system(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const db = this.prisma.client;
    const readAudit = ctx.scope('audit.read') === 'ALL';
    const jobs = ctx.scope('jobs.run') === 'ALL';
    const [jobRuns, users, recentAudit, failedLogins, lastVerify] = await Promise.all([
      jobs
        ? db.jobRun.findMany({
            distinct: ['jobName'],
            select: { id: true, jobName: true, status: true, startedAt: true },
            orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
            take: PREVIEW,
          })
        : null,
      jobs && ctx.scope('users.manage') === 'ALL' ? db.user.count() : null,
      jobs && readAudit
        ? db.auditLog.findMany({
            select: { id: true, action: true, actorName: true, entityType: true, entityId: true, outcome: true, createdAt: true },
            orderBy: { sequence: 'desc' },
            take: PREVIEW,
          })
        : null,
      jobs && readAudit ? db.auditLog.count({ where: { action: 'auth.login.failed', createdAt: { gte: ctx.daysAgo(1), lte: ctx.now } } }) : null,
      readAudit ? db.auditLog.findFirst({ where: { action: 'audit.verify' }, orderBy: { sequence: 'desc' }, select: { after: true, createdAt: true } }) : null,
    ]);
    const verification = lastVerify?.after as { ok?: boolean } | null | undefined;
    const panels: DashboardPanel[] = [];
    if (readAudit) {
      panels.push({
        id: 'audit-chain',
        title: 'Audit chain',
        href: '/audit/verify',
        metrics: [{ label: 'Last verification', value: lastVerify ? (verification?.ok ? 'VERIFIED' : 'BROKEN') : 'NEVER_RUN', format: 'status', attention: !!lastVerify && !verification?.ok }],
      });
    }
    if (jobRuns) {
      panels.push({
        id: 'system',
        title: 'System activity',
        metrics: [
          ...(users === null ? [] : [{ label: 'User accounts', value: users, href: '/settings/users' }]),
          ...(failedLogins === null ? [] : [{ label: 'Failed logins in 24 hours', value: failedLogins, href: '/audit?filter[action]=auth.login.failed' }]),
        ],
        rows: jobRuns.map((row) => ({ id: row.id, label: row.jobName.replaceAll('-', ' '), status: row.status, date: row.startedAt.toISOString() })),
        empty: 'No job runs have been recorded.',
      });
    }
    if (recentAudit) {
      panels.push({
        id: 'audit-activity',
        title: 'Recent audit activity',
        href: '/audit',
        rows: recentAudit.map((row) => ({
          id: row.id,
          label: row.action.replaceAll('.', ' '),
          detail: row.actorName,
          date: row.createdAt.toISOString(),
          status: row.outcome,
          href: row.entityId ? `/audit/entities/${row.entityType}/${row.entityId}` : undefined,
        })),
        empty: 'No audit entries are available.',
      });
    }
    return panels;
  }
}
