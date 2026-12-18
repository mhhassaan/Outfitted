import { Injectable } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Notification rows of the loan flows. Dedupe keys make every one safe to send twice (FR-ASG-018). */
@Injectable()
export class LoanNotifier {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.client;
  }

  /** Writes one notification per recipient; returns how many were new. */
  async send(userIds: readonly string[], n: { type: NotificationType; title: string; message: string; link: string; entityType: string; entityId: string; dedupeKey: string }): Promise<number> {
    const ids = [...new Set(userIds)];
    if (!ids.length) return 0;
    const res = await this.db.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        type: n.type,
        title: n.title.slice(0, 150),
        message: n.message.slice(0, 500),
        link: n.link,
        entityType: n.entityType,
        entityId: n.entityId,
        dedupeKey: n.dedupeKey.slice(0, 160),
      })),
      skipDuplicates: true,
    });
    return res.count;
  }

  /** Active users who hold a role with the permission (IT for loans.manage). */
  async holdersOf(permission: string): Promise<string[]> {
    const rows = await this.db.user.findMany({
      where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { archivedAt: null, rolePermissionsByRole: { some: { permission: { code: permission } } } } } } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  /** Active users with a role code (for example ADMIN_STORE: the "Admin" of the overdue ladder, BR-039). */
  async holdersOfRole(roleCode: string): Promise<string[]> {
    const rows = await this.db.user.findMany({
      where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { code: roleCode, archivedAt: null } } } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }
}
