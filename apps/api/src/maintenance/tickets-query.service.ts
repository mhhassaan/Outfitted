import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { depreciationOf } from '../assets/asset-view';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { money, repairOrReplace } from '../assets/depreciation';
import { scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import type { Principal, Scope } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { MaintPerm, PRIORITIES, TICKET_STATUSES, TICKET_TYPES, canSeeTicketCost } from './maintenance-permissions';
import { TICKET_INCLUDE, TicketRow, toTicketView } from './ticket-view';
import { TicketStatusName, TICKET_TRANSITIONS, canReopenOn, dayOf } from './ticket-math';

const FILTERS = ['status', 'priority', 'assetId', 'assigneeId', 'reportedById', 'type', 'warrantyClaim', 'recommendRetire', 'openedFrom', 'openedTo'] as const;
const SORTS = ['openedAt', 'number', 'priority', 'status', 'updatedAt'] as const;

/** `tickets.read` row scope (FR-MNT-015): OWN is a ticket the caller reported or holds the asset of, TEAM adds the direct reports'. */
export function ticketScopeWhere(scope: Scope, me: string): Prisma.MaintenanceTicketWhereInput {
  switch (scope) {
    case 'ALL':
      return {};
    case 'OWN':
      return { OR: [{ reportedById: me }, { asset: { is: { currentHolderId: me } } }, { repairLoan: { is: { borrowerId: me } } }] };
    case 'TEAM':
      return {
        OR: [
          { reportedById: me },
          { reportedBy: { is: { managerId: me } } },
          { asset: { is: { currentHolderId: me } } },
          { asset: { is: { currentHolder: { is: { managerId: me } } } } },
          { repairLoan: { is: { OR: [{ borrowerId: me }, { borrower: { is: { managerId: me } } }] } } },
        ],
      };
  }
}

/** Reads of tickets: list, detail with comments and the repair-or-replace advice, per-asset repair history, assignee picker. */
@Injectable()
export class TicketsQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly life: AssetLifecycle,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private scope(p: Principal): Scope {
    const s = scopeFor(p, MaintPerm.READ);
    if (!s) throw ApiError.forbidden('Missing permission', { required: [MaintPerm.READ] });
    return s;
  }

  async assertInScope(id: string, p: Principal): Promise<void> {
    const row = await this.db.maintenanceTicket.findFirst({ where: { AND: [{ id }, ticketScopeWhere(this.scope(p), p.userId)] }, select: { id: true } });
    if (!row) throw ApiError.notFound('Ticket');
  }

  private async viewOptions(p: Principal) {
    const [autoCloseDays, reopenDays] = await Promise.all([this.settings.get<number>('ticket.autoCloseDays'), this.settings.get<number>('ticket.reopenDays')]);
    return { cost: canSeeTicketCost(p.permissions), today: dayOf(this.clock.now()), autoCloseDays, reopenDays };
  }

  async list(q: FlatQuery, p: Principal): Promise<Page<ReturnType<typeof toTicketView>>> {
    const pg = parsePagination(q);
    const f = parseFilters({ filter: q.filter ?? {} }, FILTERS);
    const sort = parseSort(q.sort, SORTS, [{ field: 'openedAt', direction: 'desc' }]);
    const enumCheck = (name: string, vals: string[] | undefined, allowed: readonly string[]) => {
      for (const v of vals ?? []) if (!allowed.includes(v)) throw new ApiError('INVALID_FILTER', `Unknown ${name} ${v}`, { field: `filter[${name}]`, allowed: [...allowed] });
    };
    enumCheck('status', f.status, TICKET_STATUSES);
    enumCheck('priority', f.priority, PRIORITIES);
    enumCheck('type', f.type, TICKET_TYPES);
    const where: Prisma.MaintenanceTicketWhereInput[] = [ticketScopeWhere(this.scope(p), p.userId)];
    if (f.status) where.push({ status: { in: f.status as never[] } });
    if (f.priority) where.push({ priority: { in: f.priority as never[] } });
    if (f.type) where.push({ type: { in: f.type as never[] } });
    for (const key of ['assetId', 'assigneeId', 'reportedById'] as const) {
      if (!f[key]) continue;
      for (const v of f[key]) if (!/^[0-9a-f-]{36}$/i.test(v)) throw new ApiError('INVALID_FILTER', `${key} must be a uuid`, { field: `filter[${key}]` });
      where.push({ [key]: { in: f[key] } });
    }
    if (f.warrantyClaim) where.push({ warrantyClaim: f.warrantyClaim[0] === 'true' });
    if (f.recommendRetire) where.push({ recommendRetire: f.recommendRetire[0] === 'true' });
    for (const [key, op] of [
      ['openedFrom', 'gte'],
      ['openedTo', 'lte'],
    ] as const) {
      if (!f[key]) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f[key][0])) throw new ApiError('INVALID_FILTER', `${key} must be YYYY-MM-DD`, { field: `filter[${key}]` });
      where.push({ openedAt: { [op]: new Date(`${f[key][0]}T${op === 'gte' ? '00:00:00' : '23:59:59.999'}+05:00`) } });
    }
    const text = q.q?.trim();
    if (text) {
      const n = /^(?:TKT-)?0*(\d{1,9})$/i.exec(text);
      where.push({
        OR: [
          ...(n ? [{ number: Number(n[1]) }] : []),
          { title: { contains: text, mode: 'insensitive' as const } },
          { asset: { is: { tag: { contains: text, mode: 'insensitive' as const } } } },
          { asset: { is: { serial: { contains: text, mode: 'insensitive' as const } } } },
        ],
      });
    }
    const orderBy = sort.map((s) => ({ [s.field]: s.direction })) as Prisma.MaintenanceTicketOrderByWithRelationInput[];
    orderBy.push({ id: 'asc' });
    const [rows, total, vo] = await Promise.all([
      this.db.maintenanceTicket.findMany({ where: { AND: where }, include: TICKET_INCLUDE, orderBy, skip: pg.skip, take: pg.take }),
      this.db.maintenanceTicket.count({ where: { AND: where } }),
      this.viewOptions(p),
    ]);
    return toPage(
      rows.map((r) => toTicketView(r, vo)),
      total,
      pg,
    );
  }

  /** What the caller can do next, for the buttons of the detail screen (the API still decides). */
  private actions(t: TicketRow, p: Principal, loanerOut: boolean, reopenDays: number, today: string): string[] {
    const manage = p.permissions.has(MaintPerm.MANAGE);
    const status = t.status as TicketStatusName;
    const out: string[] = [];
    const mine = t.reportedById === p.userId;
    if (t.asset.disposalPending) return loanerOut && manage ? ['loaner:return', 'comment'] : ['comment'];
    if (manage) {
      for (const to of TICKET_TRANSITIONS[status]) if (to !== 'OPEN' && to !== 'CLOSED') out.push(`status:${to}`);
      if (status === 'RESOLVED' || status === 'OPEN' || status === 'IN_PROGRESS' || status === 'WAITING_VENDOR') out.push('close');
      if (['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'].includes(status)) {
        out.push('edit');
        if (['IN_STOCK', 'ASSIGNED', 'IN_REPAIR'].includes(t.asset.status)) out.push('report-lost');
        if ((t.asset.currentHolderId && t.type === 'CORRECTIVE') || t.repairLoan) out.push(loanerOut ? 'loaner:return' : 'loaner:issue');
      }
      if (t.recommendRetire && ['RESOLVED', 'CLOSED'].includes(status)) out.push('retire:decline', 'retire:propose');
    } else {
      if (mine && status === 'RESOLVED') out.push('close');
      if (mine && status === 'OPEN') out.push('cancel');
    }
    if ((manage || mine) && canReopenOn({ status, resolvedAt: t.resolvedAt, closedAt: t.closedAt }, reopenDays, today) && !t.asset.disposalPending) out.push('reopen');
    out.push('comment');
    return out;
  }

  async detail(id: string, p: Principal) {
    const row = await this.db.maintenanceTicket.findFirst({ where: { AND: [{ id }, ticketScopeWhere(this.scope(p), p.userId)] }, include: TICKET_INCLUDE });
    if (!row) throw ApiError.notFound('Ticket');
    const vo = await this.viewOptions(p);
    const view = toTicketView(row, vo);
    const [comments, loanerAssignment, schedule, asset, history] = await Promise.all([
      this.db.comment.findMany({ where: { ticketId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { author: { select: { id: true, name: true } } } }),
      this.db.assignment.findFirst({
        where: { loanerForTicketId: id },
        orderBy: { assignedAt: 'desc' },
        select: { id: true, assignedAt: true, returnedAt: true, user: { select: { id: true, name: true } } },
      }),
      row.scheduleId ? this.db.maintenanceSchedule.findUnique({ where: { id: row.scheduleId }, select: { id: true, title: true, checklist: true, intervalDays: true } }) : null,
      this.life.load(row.assetId),
      this.assetHistory(row.assetId, p),
    ]);
    const advice = await this.advice(row, asset, history, vo.cost);
    const loanerOut = !!loanerAssignment && loanerAssignment.returnedAt === null;
    return {
      ...view,
      loaner: view.loaner
        ? {
            ...view.loaner,
            assignmentId: loanerAssignment?.id ?? null,
            issuedAt: loanerAssignment?.assignedAt.toISOString() ?? null,
            returnedAt: loanerAssignment?.returnedAt?.toISOString() ?? null,
            out: loanerOut,
            holder: loanerAssignment?.user ?? null,
          }
        : null,
      schedule: schedule ? { id: schedule.id, title: schedule.title, checklist: schedule.checklist, intervalDays: schedule.intervalDays } : null,
      comments: comments.map((c) => ({ id: c.id, body: c.body, createdAt: c.createdAt.toISOString(), author: c.author })),
      repairOrReplace: advice,
      assetHistory: history,
      allowedActions: this.actions(row, p, loanerOut, vo.reopenDays, vo.today),
    };
  }

  /** Repair-or-replace advice for the ticket page: verdict always, amounts only with cost rights (FR-MNT-011). */
  private async advice(row: TicketRow, asset: Awaited<ReturnType<AssetLifecycle['load']>>, history: { totalCost: string | null }, cost: boolean) {
    if (row.type !== 'CORRECTIVE') return null;
    const ratio = await this.settings.get<number>('repair.replaceRatio', { categoryId: asset.itemModel.categoryId });
    const agg = await this.db.maintenanceTicket.aggregate({ where: { assetId: row.assetId, status: { not: 'CANCELLED' } }, _sum: { partsCost: true, labourCost: true } });
    const total = new Prisma.Decimal(agg._sum.partsCost ?? 0).plus(agg._sum.labourCost ?? 0);
    const dep = depreciationOf(asset, this.clock.now());
    const v = repairOrReplace(cost ? total : 0, dep.bookValue, ratio, dep.pastUsefulLife);
    return {
      recommend: row.recommendRetire || v.recommend,
      reasons: v.reasons,
      ratio,
      pastUsefulLife: dep.pastUsefulLife,
      ...(cost ? { totalRepairCost: money(total), bookValue: money(dep.bookValue) } : {}),
      recorded: row.recommendRetire,
      declined: row.retireDeclinedAt !== null,
    };
  }

  /** Faults and repair cost of one asset (FR-MNT-014). The cost is null without cost rights. */
  async assetHistory(assetId: string, p: Principal) {
    const where = { assetId, status: { not: 'CANCELLED' as const } };
    const [count, agg, last] = await Promise.all([
      this.db.maintenanceTicket.count({ where: { ...where, type: 'CORRECTIVE' } }),
      this.db.maintenanceTicket.aggregate({ where, _sum: { partsCost: true, labourCost: true, downtimeHours: true } }),
      this.db.maintenanceTicket.findFirst({ where, orderBy: { openedAt: 'desc' }, select: { openedAt: true } }),
    ]);
    const cost = canSeeTicketCost(p.permissions);
    return {
      assetId,
      faultCount: count,
      lastOpenedAt: last?.openedAt.toISOString() ?? null,
      downtimeHours: agg._sum.downtimeHours ? money(agg._sum.downtimeHours) : '0.00',
      totalCost: cost ? money(new Prisma.Decimal(agg._sum.partsCost ?? 0).plus(agg._sum.labourCost ?? 0)) : null,
      costMasked: !cost,
    };
  }

  /** The asset must be inside the caller's tickets.read reach: its holder or reporter of one of its tickets (OWN). */
  async assetSummary(assetId: string, p: Principal) {
    const scope = this.scope(p);
    if (scope !== 'ALL') {
      const hit = await this.db.maintenanceTicket.findFirst({ where: { AND: [{ assetId }, ticketScopeWhere(scope, p.userId)] }, select: { id: true } });
      if (!hit) throw ApiError.notFound('Asset');
    }
    return this.assetHistory(assetId, p);
  }

  /** The assignee of a ticket or schedule: an active user who holds tickets.manage. */
  async assertAssignee(userId: string, field = 'assigneeId'): Promise<void> {
    const u = await this.db.user.findUnique({ where: { id: userId }, select: { id: true, status: true } });
    if (!u) throw ApiError.validation([{ field, message: 'user not found' }]);
    if (u.status === 'INACTIVE') throw ApiError.conflict('The assignee is inactive', { field });
    const holds = await this.db.userRole.count({ where: { userId, role: { archivedAt: null, rolePermissionsByRole: { some: { permission: { code: MaintPerm.MANAGE } } } } } });
    if (!holds) throw ApiError.validation([{ field, message: 'the assignee must be an IT user who can manage tickets' }]);
  }

  /** IT users who can be assigned a ticket. */
  async assignees() {
    const rows = await this.db.user.findMany({
      where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { archivedAt: null, rolePermissionsByRole: { some: { permission: { code: MaintPerm.MANAGE } } } } } } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return { items: rows };
  }
}
