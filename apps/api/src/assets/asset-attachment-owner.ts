import { Injectable, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import { scopeFor } from '../auth/scope';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AssetPerm } from './asset-permissions';
import { assetScopeWhere } from './asset-scope';

/**
 * Parent scope of attachments on an asset (SCR-16f): read needs the asset inside the caller's assets.read scope,
 * write needs assets.update. Without this handler the attachment routes answer 404 for type ASSET (fail closed).
 */
@Injectable()
export class AssetAttachmentOwner implements OnModuleInit {
  constructor(
    private readonly registry: AttachmentOwnerRegistry,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      ownerType: 'ASSET',
      canRead: (p, id) => this.canRead(p, id),
      canWrite: async (p, id) => p.permissions.has(AssetPerm.UPDATE) && (await this.canRead(p, id)),
    });
  }

  async canRead(p: Pick<Principal, 'permissions' | 'scopes' | 'userId'>, id: string): Promise<boolean> {
    const scope = scopeFor(p, AssetPerm.READ);
    if (!scope) return false;
    const row = await this.prisma.client.asset.findFirst({ where: { AND: [{ id }, assetScopeWhere(scope, p.userId)] }, select: { id: true } });
    return !!row;
  }
}
