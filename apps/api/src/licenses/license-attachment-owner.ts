import { Injectable, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import { scopeFor } from '../auth/scope';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { LicPerm } from './license-permissions';
import { LicensesService } from './licenses.service';

/**
 * Parent scope of attachments on a license (SCR-33 Attachments tab): read needs the license inside the caller's
 * licenses.read scope, write needs licenses.manage. Contracts, quotes and invoices of the subscription go here.
 */
@Injectable()
export class LicenseAttachmentOwner implements OnModuleInit {
  constructor(
    private readonly registry: AttachmentOwnerRegistry,
    private readonly prisma: PrismaService,
    private readonly licenses: LicensesService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      ownerType: 'LICENSE',
      canRead: (p, id) => this.canRead(p, id),
      canWrite: async (p, id) => p.permissions.has(LicPerm.MANAGE) && (await this.canRead(p, id)),
      costReadPermissions: [LicPerm.MANAGE, LicPerm.RENEW],
    });
  }

  async canRead(p: Pick<Principal, 'permissions' | 'scopes' | 'userId'>, id: string): Promise<boolean> {
    const scope = scopeFor(p, LicPerm.READ);
    if (!scope) return false;
    const row = await this.prisma.client.softwareLicense.findFirst({ where: { AND: [{ id }, this.licenses.scopeWhere(scope, p.userId)] }, select: { id: true } });
    return !!row;
  }
}
