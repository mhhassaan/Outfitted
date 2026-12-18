import { Injectable } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { PrismaService } from '../prisma/prisma.service';
import { ticketNumber } from './ticket-math';
import { MaintPerm } from './maintenance-permissions';

export interface TicketNoticeSubject {
  id: string;
  number: number;
  status: string;
  priority: string;
  reportedById: string;
  assigneeId: string | null;
  asset: { tag: string; currentHolderId: string | null; itemModel: { categoryId: string } };
}

/**
 * Ticket notifications (SRS 5.3): TICKET_UPDATED to the reporter, the holder and the assignee on each status change
 * and comment (FR-MNT-013), TICKET_ASSIGNED to a new assignee, MAINTENANCE_DUE and RETIRE_RECOMMENDED to IT.
 * Written in the caller's transaction, deduped per user and key.
 */
@Injectable()
export class MaintenanceNotifier {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async send(
    userIds: Iterable<string | null | undefined>,
    except: string | null | undefined,
    n: { type: NotificationType; title: string; message: string; dedupe: string; link: string; entityType: string; entityId: string },
  ): Promise<number> {
    const ids = [...new Set([...userIds].filter((u): u is string => !!u && u !== except))];
    if (!ids.length) return 0;
    const active = await this.db.user.findMany({ where: { id: { in: ids }, status: { not: 'INACTIVE' } }, select: { id: true } });
    const res = await this.db.notification.createMany({
      data: active.map((u) => ({
        userId: u.id,
        type: n.type,
        title: n.title.slice(0, 150),
        message: n.message.slice(0, 500),
        link: n.link,
        entityType: n.entityType,
        entityId: n.entityId,
        dedupeKey: `${n.type}:${n.dedupe}`.slice(0, 160),
      })),
      skipDuplicates: true,
    });
    return res.count;
  }

  /** IT users who handle a category: holders of the managing role, else everybody who can manage tickets. */
  async itRecipients(categoryId: string): Promise<string[]> {
    const role = await this.life.managingRole(categoryId);
    const where = role
      ? { userRolesByUser: { some: { role: { code: role, archivedAt: null } } } }
      : { userRolesByUser: { some: { role: { archivedAt: null, rolePermissionsByRole: { some: { permission: { code: MaintPerm.MANAGE } } } } } } };
    const rows = await this.db.user.findMany({ where: { status: { not: 'INACTIVE' }, ...where }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  /** A new fault ticket: IT is told. */
  async opened(t: TicketNoticeSubject, actorId: string | null): Promise<void> {
    const it = await this.itRecipients(t.asset.itemModel.categoryId);
    await this.send(it, actorId, {
      type: 'TICKET_UPDATED',
      title: `New ticket ${ticketNumber(t.number)}`,
      message: `Ticket ${ticketNumber(t.number)} (${t.priority}) was opened for ${t.asset.tag}.`,
      dedupe: `${t.id}:OPEN`,
      link: `/tickets/${t.id}`,
      entityType: 'ticket',
      entityId: t.id,
    });
  }

  /** Status change: reporter, holder and assignee, except the person who did it (FR-MNT-013). `salt` separates repeated statuses (reopen). */
  async statusChanged(t: TicketNoticeSubject, actorId: string | null, salt = ''): Promise<void> {
    await this.send([t.reportedById, t.asset.currentHolderId, t.assigneeId], actorId, {
      type: 'TICKET_UPDATED',
      title: `Ticket ${ticketNumber(t.number)} is now ${t.status.toLowerCase().replace(/_/g, ' ')}`,
      message: `Ticket ${ticketNumber(t.number)} for ${t.asset.tag} is now ${t.status}.`,
      dedupe: `${t.id}:${t.status}${salt}`,
      link: `/tickets/${t.id}`,
      entityType: 'ticket',
      entityId: t.id,
    });
  }

  async assigned(t: TicketNoticeSubject, assigneeId: string, actorId: string | null): Promise<void> {
    await this.send([assigneeId], actorId, {
      type: 'TICKET_ASSIGNED',
      title: 'Ticket assigned to you',
      message: `Ticket ${ticketNumber(t.number)} (${t.priority}) was assigned to you.`,
      dedupe: `${t.id}:${assigneeId}`,
      link: `/tickets/${t.id}`,
      entityType: 'ticket',
      entityId: t.id,
    });
  }

  async commented(t: TicketNoticeSubject, commentId: string, authorId: string): Promise<void> {
    await this.send([t.reportedById, t.asset.currentHolderId, t.assigneeId], authorId, {
      type: 'TICKET_UPDATED',
      title: `New comment on ${ticketNumber(t.number)}`,
      message: `A comment was added to ticket ${ticketNumber(t.number)} for ${t.asset.tag}.`,
      dedupe: `comment:${commentId}`,
      link: `/tickets/${t.id}`,
      entityType: 'ticket',
      entityId: t.id,
    });
  }

  /** Repair-or-replace verdict at RESOLVED: IT decides to propose a disposal or keep the asset (BR-118). */
  async retireRecommended(t: TicketNoticeSubject, actorId: string | null): Promise<void> {
    const it = await this.itRecipients(t.asset.itemModel.categoryId);
    await this.send([...it, t.assigneeId], actorId, {
      type: 'RETIRE_RECOMMENDED',
      title: `Retirement recommended for ${t.asset.tag}`,
      message: `Ticket ${ticketNumber(t.number)}: the repair cost or age of ${t.asset.tag} calls for a disposal proposal, or keep it with a reason.`,
      dedupe: t.id,
      link: `/tickets/${t.id}`,
      entityType: 'ticket',
      entityId: t.id,
    });
  }

  /** Preventive schedule due: the assignee, else IT of the category (SRS 5.3 MAINTENANCE_DUE). */
  async maintenanceDue(s: { id: string; title: string; assigneeId: string | null }, dueDate: string, categoryId: string): Promise<number> {
    const to = s.assigneeId ? [s.assigneeId] : await this.itRecipients(categoryId);
    return this.send(to, null, {
      type: 'MAINTENANCE_DUE',
      title: `Preventive maintenance due: ${s.title}`,
      message: `Preventive maintenance due on ${dueDate}: ${s.title}.`,
      dedupe: `${s.id}:${dueDate}`,
      link: '/maintenance/schedules',
      entityType: 'maintenance_schedule',
      entityId: s.id,
    });
  }
}
