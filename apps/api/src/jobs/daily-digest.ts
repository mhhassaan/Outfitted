import type { Prisma } from '@prisma/client';
import { isWorkingDay } from '../approvals/working-days';
import { CLEARANCE_SIGNOFF } from '../me/sources/clearances.source';
import { EMPLOYEES_MANAGE } from '../me/sources/contracts.source';
import { REQUESTS_FULFIL } from '../me/sources/fulfilments.source';
import { WaitingService } from '../me/waiting.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import { optedOut } from './job-notices';

const SHARED_QUEUE_PERMISSIONS = [REQUESTS_FULFIL, CLEARANCE_SIGNOFF, EMPLOYEES_MANAGE];

export async function dailyDigest(prisma: PrismaService, settings: SettingsService, waiting: WaitingService, asOf: string, now: Date, onError: (userId: string, error: unknown) => void) {
  const [weekend, holidays] = await Promise.all([settings.get<string[]>('calendar.weekend'), settings.get<string[]>('calendar.holidays')]);
  const calendar = { weekend, holidays };
  if (!isWorkingDay(asOf, calendar)) return { processed: 0, created: 0, skipped: 0, skip: 'Outside the working calendar' };

  const db = prisma.client;
  const activeApproval = { status: { in: ['PENDING', 'ESCALATED'] }, activatedAt: { not: null } } satisfies Prisma.ApprovalWhereInput;
  const dedupeKeyFor = (userId: string) => `DAILY_DIGEST:${userId}:${asOf}`;
  const users = await db.user.findMany({
    where: {
      status: { not: 'INACTIVE' },
      // A coarse filter keeps the waiting queries off accounts with no pending records or shared queues.
      // WaitingService applies the final rules and counts used by the dashboard.
      OR: [
        { assignmentsByUser: { some: { returnedAt: null, voidedAt: null, acknowledgedAt: null } } },
        { loansByBorrower: { some: { status: 'RESERVED' } } },
        { loanReservationsByUser: { some: { status: 'OFFERED' } } },
        { licenseSeatsByUser: { some: { revokedAt: null, reclaimNoticeAt: { not: null }, reclaimRepliedAt: null } } },
        { vendorReturnsByCreatedBy: { some: { status: { in: ['OPEN', 'SENT'] } } } },
        { approvalsByApprover: { some: activeApproval } },
        {
          delegationsByDelegate: {
            some: { revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now }, delegator: { approvalsByApprover: { some: activeApproval } } },
          },
        },
        {
          userRolesByUser: {
            some: { role: { approvalRuleStepsByRole: { some: { approverType: 'ROLE', rule: { approvalsByRule: { some: { ...activeApproval, approverType: 'ROLE' } } } } } } },
          },
        },
        {
          userRolesByUser: {
            some: { role: { archivedAt: null, rolePermissionsByRole: { some: { permission: { code: { in: SHARED_QUEUE_PERMISSIONS } } } } } },
          },
        },
      ],
    },
    select: {
      id: true,
      name: true,
      notificationPrefs: true,
      userRolesByUser: {
        where: { role: { archivedAt: null } },
        select: { role: { select: { code: true, rolePermissionsByRole: { select: { permission: { select: { code: true } } } } } } },
      },
    },
  });
  const alreadySent = new Set((await db.notification.findMany({ where: { type: 'DAILY_DIGEST', dedupeKey: { endsWith: `:${asOf}` } }, select: { userId: true } })).map((n) => n.userId));
  const data: Prisma.NotificationCreateManyInput[] = [];
  let errors = 0;
  const escalationDays = await settings.get<number>('approval.escalationDays');
  for (const user of users) {
    if (optedOut(user.notificationPrefs, 'DAILY_DIGEST') || alreadySent.has(user.id)) continue;
    try {
      const roles = user.userRolesByUser.map(({ role }) => role);
      const permissions = new Set(roles.flatMap((r) => r.rolePermissionsByRole.map(({ permission }) => permission.code)));
      const principal = { userId: user.id, name: user.name, sessionId: null, permissions, roleCodes: roles.map((r) => r.code) };
      const result = await waiting.forCaller(principal, { now, calendar, escalationDays });
      if (result.total === 0) continue;
      data.push({
        userId: user.id,
        type: 'DAILY_DIGEST',
        title: 'Daily digest',
        message: `You have ${result.total} items waiting: ${result.counts.approvals} approvals, ${result.total - result.counts.approvals} others.`,
        link: '/waiting',
        dedupeKey: dedupeKeyFor(user.id),
      });
    } catch (error) {
      errors += 1;
      onError(user.id, error);
    }
  }
  const created = data.length ? await prisma.runInTx(async () => (await prisma.client.notification.createMany({ data, skipDuplicates: true })).count) : 0;
  return {
    processed: users.length,
    created,
    skipped: users.length - created - errors,
    ...(errors > 0 && { error: `Could not compute the daily digest for ${errors} users` }),
  };
}
