import { Injectable, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import type { Principal } from '../common/permissions';
import { StockPerm } from './stock-permissions';

/**
 * Parent scope of proof files on a stock adjustment (FR-STK-029). The client may upload the proof before the
 * adjustment exists, under the id it will send in POST /stock/adjustments, so the parent check is the permission:
 * stock.adjust or stock.approve holders. Without this handler the attachment routes answer 404 for the type.
 */
@Injectable()
export class StockAdjustmentAttachmentOwner implements OnModuleInit {
  constructor(private readonly registry: AttachmentOwnerRegistry) {}

  onModuleInit(): void {
    this.registry.register({
      ownerType: 'STOCK_ADJUSTMENT',
      canRead: async (p: Principal) => p.permissions.has(StockPerm.ADJUST) || p.permissions.has(StockPerm.APPROVE),
      canWrite: async (p: Principal) => p.permissions.has(StockPerm.ADJUST),
    });
  }
}
