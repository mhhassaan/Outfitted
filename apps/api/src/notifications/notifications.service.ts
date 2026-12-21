import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { parsePagination, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { notificationFilters } from './notification-filters';

const INBOX_FIELDS = {
  id: true,
  type: true,
  title: true,
  message: true,
  link: true,
  entityType: true,
  entityId: true,
  seenAt: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
  ) {}

  async list(userId: string, query: Record<string, unknown>) {
    const p = parsePagination(query);
    const where = { ...notificationFilters(query), userId, dismissedAt: null };
    const notifications = this.prisma.client.notification;
    const [items, total] = await Promise.all([
      notifications.findMany({ where, select: INBOX_FIELDS, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: p.skip, take: p.take }),
      notifications.count({ where }),
    ]);
    return toPage(items, total, p);
  }

  async unreadCount(userId: string) {
    const count = await this.prisma.client.notification.count({ where: { userId, readAt: null, dismissedAt: null } });
    return { count };
  }

  change(userId: string, id: string, operation: 'read' | 'unread' | 'dismiss') {
    return this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      // Keep the state check and audit snapshots consistent with concurrent inbox and job writes.
      const rows = await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM notifications
        WHERE id = ${id}::uuid AND user_id = ${userId}::uuid AND dismissed_at IS NULL
        FOR UPDATE`;
      if (rows.length === 0) throw ApiError.notFound('Notification');

      const current = await db.notification.findUniqueOrThrow({ where: { id }, select: INBOX_FIELDS });
      const now = this.clock.now();
      if (operation === 'dismiss') {
        await db.notification.update({ where: { id }, data: { dismissedAt: now }, select: { id: true } });
        await this.audit.record({
          action: AuditAction.NOTIFICATION_DISMISS,
          entityType: 'notification',
          entityId: id,
          before: { dismissedAt: null },
          after: { dismissedAt: now.toISOString() },
        });
        return current;
      }

      const read = operation === 'read';
      if ((current.readAt !== null) === read) return current;
      const changed = await db.notification.update({ where: { id }, data: { readAt: read ? now : null }, select: INBOX_FIELDS });
      await this.audit.record({
        action: read ? AuditAction.NOTIFICATION_READ : AuditAction.NOTIFICATION_UNREAD,
        entityType: 'notification',
        entityId: id,
        before: { readAt: current.readAt?.toISOString() ?? null },
        after: { readAt: changed.readAt?.toISOString() ?? null },
      });
      return changed;
    });
  }

  changeAll(userId: string, read: boolean) {
    return this.prisma.runInTx(async () => {
      const readAt = read ? this.clock.now() : null;
      const { count: updated } = await this.prisma.client.notification.updateMany({
        where: { userId, dismissedAt: null, readAt: read ? null : { not: null } },
        data: { readAt },
      });
      if (updated > 0) {
        await this.audit.record({
          action: read ? AuditAction.NOTIFICATION_READ_ALL : AuditAction.NOTIFICATION_UNREAD_ALL,
          entityType: 'notification',
          after: { updated, readAt: readAt?.toISOString() ?? null },
        });
      }
      return { updated };
    });
  }
}
