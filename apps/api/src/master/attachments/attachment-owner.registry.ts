import { Injectable } from '@nestjs/common';
import { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { MPerm, holdsAny } from '../master.util';

/** The fixed registry of record types an attachment can hang on (FR-MDS-018, SRS 5.2.2). */
export const ATTACHMENT_OWNER_TYPES = [
  'ASSET',
  'LICENSE',
  'VENDOR',
  'PURCHASE_REQUEST',
  'PURCHASE_ORDER',
  'GOODS_RECEIPT',
  'TICKET',
  'REQUEST',
  'DISPOSAL',
  'STOCK_ADJUSTMENT',
  'VENDOR_RETURN',
  'PURCHASE_QUOTE',
  'IMPORT_BATCH',
] as const;
export type AttachmentOwnerType = (typeof ATTACHMENT_OWNER_TYPES)[number];

/**
 * Parent-scope hook. The module that owns a record type registers one handler for it at start-up:
 *
 *   constructor(registry: AttachmentOwnerRegistry) {}
 *   onModuleInit() { this.registry.register({ ownerType: 'ASSET', canRead: ..., canWrite: ... }); }
 *
 * A type without a handler answers 404 NOT_FOUND on upload, list and download (fails closed).
 */
export interface AttachmentOwnerHandler {
  readonly ownerType: AttachmentOwnerType;
  /** Parent read and scope check. false (record missing or outside the caller scope) is answered with 404. */
  canRead(principal: Principal, ownerId: string): Promise<boolean>;
  /** Write permission on the parent, or the caller created it (own fault ticket, own request). `attachments.manage` is checked by the service. */
  canWrite(principal: Principal, ownerId: string): Promise<boolean>;
  /** Codes that open INVOICE and QUOTE files besides assets.cost.read and reports.finance (for example purchases.read on purchase records). */
  readonly costReadPermissions?: readonly string[];
}

@Injectable()
export class AttachmentOwnerRegistry {
  private readonly handlers = new Map<string, AttachmentOwnerHandler>();

  constructor(private readonly prisma: PrismaService) {
    this.register({
      ownerType: 'VENDOR',
      canRead: async (_p, id) => !!(await this.prisma.client.vendor.findUnique({ where: { id }, select: { id: true } })),
      canWrite: async (p) => p.permissions.has(MPerm.VENDORS_MANAGE),
    });
    // An import batch is visible to the person who uploaded it and to holders of an import permission.
    this.register({
      ownerType: 'IMPORT_BATCH',
      canRead: async (p, id) => {
        const b = await this.prisma.client.importBatch.findUnique({ where: { id }, select: { uploadedById: true } });
        return (
          !!b &&
          (b.uploadedById === p.userId ||
            holdsAny(p, MPerm.SETTINGS_MANAGE, MPerm.USERS_MANAGE, MPerm.EMPLOYEES_MANAGE, MPerm.VENDORS_MANAGE, MPerm.STOCK_ISSUE, MPerm.ASSETS_IMPORT, MPerm.LICENSES_MANAGE))
        );
      },
      canWrite: async (p, id) => (await this.prisma.client.importBatch.findUnique({ where: { id }, select: { uploadedById: true } }))?.uploadedById === p.userId,
    });
  }

  /** Registers or replaces the handler of one owner type. */
  register(handler: AttachmentOwnerHandler): void {
    this.handlers.set(handler.ownerType, handler);
  }

  get(ownerType: string): AttachmentOwnerHandler | undefined {
    return this.handlers.get(ownerType);
  }
}
