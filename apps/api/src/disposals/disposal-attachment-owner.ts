import { Injectable, OnModuleInit } from '@nestjs/common';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import type { Principal } from '../common/permissions';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import { DisposalPerm, DisposalsQuery } from './disposals-query.service';

@Injectable()
export class DisposalAttachmentOwner implements OnModuleInit {
  constructor(
    private readonly registry: AttachmentOwnerRegistry,
    private readonly query: DisposalsQuery,
    private readonly life: AssetLifecycle,
  ) {}

  onModuleInit() {
    this.registry.register({
      ownerType: 'DISPOSAL',
      canRead: (principal, id) => this.canRead(principal, id),
      canWrite: async (principal, id) => {
        if (!principal.permissions.has(DisposalPerm.PROPOSE)) return false;
        try {
          const row = await this.query.readable(id, principal);
          if (row.status !== 'PROPOSED' && row.status !== 'APPROVED') return false;
          await this.life.assertCategoryAllowed(principal, await this.life.load(row.assetId));
          return true;
        } catch {
          return false;
        }
      },
    });
  }

  private async canRead(principal: Principal, id: string) {
    try {
      await this.query.readable(id, principal);
      return true;
    } catch {
      return false;
    }
  }
}
