import { Injectable } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { parsePagination, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { notificationFilters } from './notification-filters';
import { CRITICAL_NOTIFICATION_TYPES, OPTIONAL_NOTIFICATION_TYPES, optedOutTypes } from './notification-preferences';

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

  /** My notification choices (FR-NTF-017). Critical types are listed apart because they cannot be switched off. */
  async preferences(userId: string) {
    const user = await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { notificationPrefs: true } });
    const off = new Set(optedOutTypes(user.notificationPrefs));
    return {
      items: OPTIONAL_NOTIFICATION_TYPES.map((type) => ({ type, enabled: !off.has(type) })),
      criticalTypes: CRITICAL_NOTIFICATION_TYPES,
    };
  }

  /** Saves my choices (same shape as `preferences`). Only opt-outs are stored, as `{TYPE: false}`; a type that is not listed keeps its choice, and other keys of the JSON stay as they are. */
  updatePreferences(userId: string, items: { type: NotificationType; enabled: boolean }[]) {
    return this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { notificationPrefs: true } });
      const before = optedOutTypes(user.notificationPrefs).sort();
      const listed = new Map(items.map((i) => [i.type, i.enabled]));
      const after = OPTIONAL_NOTIFICATION_TYPES.filter((type) => (listed.has(type) ? !listed.get(type) : before.includes(type))).sort();
      const base = user.notificationPrefs && typeof user.notificationPrefs === 'object' && !Array.isArray(user.notificationPrefs) ? user.notificationPrefs : {};
      const kept = Object.fromEntries(Object.entries(base).filter(([key]) => !(OPTIONAL_NOTIFICATION_TYPES as readonly string[]).includes(key)));
      const next = { ...kept, ...Object.fromEntries(after.map((type) => [type, false])) };
      if (before.join() !== after.join()) {
        await db.user.update({ where: { id: userId }, data: { notificationPrefs: next }, select: { id: true } });
        await this.audit.record({
          action: AuditAction.NOTIFICATION_PREFERENCES_UPDATE,
          entityType: 'user',
          entityId: userId,
          before: { disabled: before },
          after: { disabled: after },
        });
      }
      return this.preferences(userId);
    });
  }
}
