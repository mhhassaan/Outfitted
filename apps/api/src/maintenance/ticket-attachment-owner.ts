import { Injectable, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import type { Principal } from '../common/permissions';
import { MaintPerm } from './maintenance-permissions';
import { TicketsQueryService } from './tickets-query.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Parent scope of attachments on a ticket (the fault photo, FR-MNT-001): read needs the ticket inside the caller's
 * tickets.read scope; write needs tickets.manage, or being the reporter. Without this handler the attachment routes
 * answer 404 for type TICKET (fail closed).
 */
@Injectable()
export class TicketAttachmentOwner implements OnModuleInit {
  constructor(
    private readonly registry: AttachmentOwnerRegistry,
    private readonly query: TicketsQueryService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      ownerType: 'TICKET',
      canRead: (p, id) => this.canRead(p, id),
      canWrite: async (p, id) => {
        if (!(await this.canRead(p, id))) return false;
        if (p.permissions.has(MaintPerm.MANAGE)) return true;
        const t = await this.prisma.client.maintenanceTicket.findUnique({ where: { id }, select: { reportedById: true } });
        return t?.reportedById === p.userId;
      },
    });
  }

  private async canRead(p: Principal, id: string): Promise<boolean> {
    try {
      await this.query.assertInScope(id, p);
      return true;
    } catch {
      return false;
    }
  }
}
