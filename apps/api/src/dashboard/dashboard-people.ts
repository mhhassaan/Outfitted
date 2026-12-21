import { Injectable } from '@nestjs/common';
import type { DashboardPanel } from '@outfitted/shared';
import type { Prisma, RequestStatus } from '@prisma/client';
import { assetScopeWhere } from '../assets/asset-scope';
import { dateOnly } from '../assets/asset-view';
import { scopeWhere } from '../auth/scope';
import { PrismaService } from '../prisma/prisma.service';
import { type DashboardContext, ownerWhere, PREVIEW } from './dashboard-context';

export const OPEN_REQUESTS: RequestStatus[] = ['SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'IN_FULFILMENT'];
const ACTIVE_LOANS: Prisma.LoanWhereInput = { status: { in: ['ACTIVE', 'EXTENDED', 'OVERDUE'] }, returnedAt: null };

@Injectable()
export class DashboardPeople {
  constructor(private readonly prisma: PrismaService) {}

  async personal(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const db = this.prisma.client;
    const userId = ctx.principal.userId;
    const loans = { ...ACTIVE_LOANS, borrowerId: userId };
    const [items, requests, activeLoans, seats, unread, due] = await Promise.all([
      ctx.has('assets.read') ? db.asset.count({ where: assetScopeWhere('OWN', userId) }) : null,
      db.request.count({ where: { requesterId: userId, status: { in: OPEN_REQUESTS } } }),
      db.loan.count({ where: loans }),
      ctx.has('licenses.read') ? db.licenseSeat.count({ where: { userId, revokedAt: null } }) : null,
      db.notification.count({ where: { userId, dismissedAt: null, readAt: null } }),
      db.loan.findMany({
        where: loans,
        select: { id: true, status: true, dueAt: true, asset: { select: { tag: true, itemModel: { select: { name: true } } } } },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        take: PREVIEW,
      }),
    ]);
    return [
      {
        id: 'personal',
        title: 'My overview',
        metrics: [
          ...(items === null ? [] : [{ label: 'Items held', value: items, href: '/my-items' }]),
          { label: 'Open requests', value: requests, href: '/my-requests' },
          { label: 'Active loans', value: activeLoans, href: '/my-items?tab=loans' },
          ...(seats === null ? [] : [{ label: 'Software seats', value: seats, href: '/my-items?tab=seats' }]),
          { label: 'Unread notifications', value: unread, href: '/notifications' },
        ],
      },
      {
        id: 'my-loans',
        title: 'My active loans',
        href: '/my-items?tab=loans',
        rows: due.map((row) => ({
          id: row.id,
          label: row.asset.itemModel.name,
          detail: row.asset.tag,
          date: dateOnly(row.dueAt),
          status: row.dueAt && row.dueAt < ctx.day ? 'OVERDUE' : row.status,
        })),
        empty: 'You have no active loans.',
      },
    ];
  }

  async team(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const { principal } = ctx;
    if (ctx.scope('assets.read') !== 'TEAM' && ctx.scope('requests.read') !== 'TEAM' && ctx.scope('employees.read') !== 'TEAM') return [];
    const db = this.prisma.client;
    const [items, requests, loans] = await Promise.all([
      ctx.scope('assets.read') === 'TEAM' ? db.asset.count({ where: assetScopeWhere('TEAM', principal.userId) }) : null,
      ctx.scope('requests.read') === 'TEAM' ? db.request.count({ where: { ...ownerWhere(ctx, 'requests.read', 'requesterId', 'requester'), status: { in: OPEN_REQUESTS } } }) : null,
      ctx.scope('assets.read') === 'TEAM'
        ? db.loan.count({
            where: {
              ...ACTIVE_LOANS,
              ...(scopeWhere('TEAM', principal.userId, { ownerIdField: 'borrowerId', ownerRelation: 'borrower' }) as Prisma.LoanWhereInput),
              dueAt: { gte: ctx.day, lte: ctx.daysFromToday(7) },
            },
          })
        : null,
    ]);
    return [
      {
        id: 'team',
        title: 'Team overview',
        metrics: [
          ...(items === null ? [] : [{ label: 'Items held', value: items, href: '/assets' }]),
          ...(requests === null ? [] : [{ label: 'Requests in progress', value: requests }]),
          ...(loans === null ? [] : [{ label: 'Loans due in 7 days', value: loans, href: '/loans' }]),
        ],
      },
    ];
  }

  async employeeEvents(ctx: DashboardContext): Promise<DashboardPanel[]> {
    if (!ctx.has('employees.manage') || !ctx.scope('employees.read')) return [];
    const db = this.prisma.client;
    const dateRange = { gte: ctx.day, lte: ctx.daysFromToday(30) };
    const where: Prisma.EmployeeEventWhereInput = {
      ...ownerWhere(ctx, 'employees.read', 'userId', 'user'),
      status: { in: ['PLANNED', 'IN_PROGRESS'] },
    };
    const [joiners, leavers, movers, contracts, clearances] = await Promise.all([
      db.employeeEvent.count({ where: { ...where, type: 'JOINER' } }),
      db.employeeEvent.count({ where: { ...where, type: 'LEAVER' } }),
      db.employeeEvent.count({ where: { ...where, type: 'MOVER', effectiveDate: dateRange } }),
      db.user.count({
        where: { ...ownerWhere(ctx, 'employees.read', 'id'), status: { not: 'INACTIVE' }, employmentType: { in: ['CONTRACTOR', 'INTERN', 'CONSULTANT'] }, contractEndsAt: dateRange },
      }),
      db.employeeEvent.findMany({
        where: { ...where, type: 'LEAVER' },
        select: {
          id: true,
          effectiveDate: true,
          status: true,
          itSignedAt: true,
          adminSignedAt: true,
          user: { select: { name: true } },
          _count: { select: { clearanceLinesByEmployeeEvent: { where: { status: 'OPEN' } } } },
        },
        orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }],
        take: PREVIEW,
      }),
    ]);
    return [
      {
        id: 'people',
        title: 'People',
        href: '/employees',
        metrics: [
          { label: 'Open joiners', value: joiners },
          { label: 'Open leavers', value: leavers, href: '/clearances' },
          { label: 'Moves in 30 days', value: movers },
          { label: 'Contracts ending in 30 days', value: contracts, href: '/employees/contracts' },
        ],
      },
      {
        id: 'clearances',
        title: 'Leaver clearance',
        href: '/clearances',
        rows: clearances.map((row) => ({
          id: row.id,
          label: row.user.name,
          detail: `${row._count.clearanceLinesByEmployeeEvent} open lines · ${Number(!!row.itSignedAt) + Number(!!row.adminSignedAt)} of 2 sign-offs`,
          date: dateOnly(row.effectiveDate),
          status: row.status,
          href: `/clearances/${row.id}`,
        })),
        empty: 'No leaver clearances are open.',
      },
    ];
  }
}
