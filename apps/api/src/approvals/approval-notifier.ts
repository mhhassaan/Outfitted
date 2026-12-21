import { Injectable } from '@nestjs/common';
import type { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  /** Without the type prefix: the row stores `<TYPE>:<key>` (SRS 5.3 dedupe keys). */
  key: string;
  link?: string | null;
  entityType?: string;
  entityId?: string;
}

/**
 * Writes notification rows inside the current transaction (SRS 5.3). A second create with the same dedupe key for
 * the same user is ignored, so repeated job runs and repeated calls change nothing.
 */
@Injectable()
export class ApprovalNotifier {
  constructor(private readonly prisma: PrismaService) {}

  async notify(n: NotifyInput | NotifyInput[]): Promise<number> {
    const rows = (Array.isArray(n) ? n : [n]).map((x) => ({
      userId: x.userId,
      type: x.type,
      title: x.title.slice(0, 150),
      message: x.message.slice(0, 500),
      dedupeKey: `${x.type}:${x.key}`.slice(0, 160),
      link: x.link ?? null,
      entityType: x.entityType ?? null,
      entityId: x.entityId ?? null,
    }));
    if (!rows.length) return 0;
    return (await this.prisma.client.notification.createMany({ data: rows, skipDuplicates: true })).count;
  }

  /** Active holders of a role code, for notifications addressed to a role ("IT_ASSET_MANAGER or ADMIN_STORE holders"). */
  async holdersOf(roleCodes: string[]): Promise<string[]> {
    const rows = await this.prisma.client.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT u.id::text AS id FROM users u
      JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.code = ANY(${roleCodes}) AND r.archived_at IS NULL AND u.status <> 'INACTIVE'`;
    return rows.map((r) => r.id);
  }
}
