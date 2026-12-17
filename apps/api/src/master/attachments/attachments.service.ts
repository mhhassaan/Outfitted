import { Inject, Injectable } from '@nestjs/common';
import type { Attachment } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Principal } from '../../common/permissions';
import { APP_CONFIG, AppConfig } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { MPerm, holdsAny } from '../master.util';
import { AttachmentOwnerHandler, AttachmentOwnerRegistry } from './attachment-owner.registry';
import { AttachmentScanner } from './attachment-scanner';
import { cleanFileName, sniffAttachment } from './attachment-sniff';
import { AttachmentStorage } from './attachment-storage.service';
import { GATED_KINDS } from './attachments.dto';
import type { AttachmentResponse } from './attachments.dto';

export const MAX_ATTACHMENT_BYTES = 10_485_760;

const view = (a: Attachment): AttachmentResponse => ({
  id: a.id,
  name: a.fileName,
  size: a.sizeBytes,
  contentType: a.mimeType,
  ownerType: a.ownerType,
  ownerId: a.ownerId,
  kind: a.kind,
  uploadedById: a.uploadedById,
  createdAt: a.createdAt.toISOString(),
});

/** Attachments on local disk (FR-MDS-018, FR-MDS-019). The owner registry runs the parent scope check on every route. */
@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly registry: AttachmentOwnerRegistry,
    private readonly storage: AttachmentStorage,
    private readonly scanner: AttachmentScanner,
    private readonly settings: SettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Resolves the owner handler and runs the parent read check; an unknown type or a hidden record is 404. */
  private async readableOwner(p: Principal, ownerType: string, ownerId: string): Promise<AttachmentOwnerHandler> {
    const h = this.registry.get(ownerType);
    if (!h || !(await h.canRead(p, ownerId))) throw ApiError.notFound('Record');
    return h;
  }

  private canOpenGated(p: Principal, h: AttachmentOwnerHandler): boolean {
    return holdsAny(p, MPerm.ASSETS_COST_READ, MPerm.REPORTS_FINANCE, ...(h.costReadPermissions ?? []));
  }

  async upload(file: Express.Multer.File | undefined, body: { ownerType: string; ownerId: string; kind?: Attachment['kind'] }, p: Principal): Promise<AttachmentResponse> {
    if (!file) throw ApiError.validation([{ field: 'file', message: 'a file is required (multipart field "file")' }]);
    const handler = await this.readableOwner(p, body.ownerType, body.ownerId);
    if (!p.permissions.has(MPerm.ATTACHMENTS_MANAGE) && !(await handler.canWrite(p, body.ownerId))) {
      throw ApiError.forbidden('Missing permission', { required: [MPerm.ATTACHMENTS_MANAGE] }).withDenied({
        action: 'attachment.upload',
        entityType: 'attachment',
        input: { ownerType: body.ownerType, ownerId: body.ownerId },
      });
    }
    if (file.size > MAX_ATTACHMENT_BYTES) throw new ApiError('FILE_TOO_LARGE', 'The file is larger than 10 MB', { maxBytes: MAX_ATTACHMENT_BYTES });
    const bytes = file.buffer;
    const name = cleanFileName(file.originalname);
    const sniffed = await sniffAttachment(bytes, name, file.mimetype);
    if (this.config.attachScan.enabled) {
      const r = await this.scanner.scan(bytes);
      if (!r.clean) throw new ApiError('FILE_REJECTED', 'The antivirus check rejected the file', { signature: r.signature ?? 'unknown' });
    }
    const max = await this.settings.get<number>('attach.maxPerOwner');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const key = await this.storage.put(bytes, sniffed.ext);
    try {
      const row = await this.prisma.runInTx(async () => {
        const db = this.prisma.client;
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'attachments:' + body.ownerId}))`;
        const count = await db.attachment.count({ where: { ownerType: body.ownerType, ownerId: body.ownerId } });
        if (count >= max) throw new ApiError('FILE_REJECTED', `At most ${max} attachments are allowed per record`, { limit: max, count });
        const created = await db.attachment.create({
          data: {
            ownerType: body.ownerType,
            ownerId: body.ownerId,
            kind: body.kind ?? 'OTHER',
            fileName: name,
            mimeType: sniffed.mime,
            sizeBytes: bytes.length,
            storageKey: key,
            sha256,
            uploadedById: p.userId,
          },
        });
        await this.audit.record({
          action: AuditAction.ATTACHMENT_UPLOAD,
          entityType: 'attachment',
          entityId: created.id,
          after: { ownerType: created.ownerType, ownerId: created.ownerId, kind: created.kind, fileName: created.fileName, contentType: created.mimeType, size: created.sizeBytes, sha256 },
        });
        return created;
      });
      return view(row);
    } catch (e) {
      await this.storage.discard(key);
      throw e;
    }
  }

  async list(ownerType: string | undefined, ownerId: string | undefined, p: Principal): Promise<AttachmentResponse[]> {
    if (!ownerType || !ownerId) throw new ApiError('INVALID_FILTER', 'filter[ownerType] and filter[ownerId] are required', { field: 'filter' });
    if (!/^[0-9a-f-]{36}$/i.test(ownerId)) throw new ApiError('INVALID_FILTER', 'filter[ownerId] must be a UUID', { field: 'filter[ownerId]' });
    const handler = await this.readableOwner(p, ownerType, ownerId);
    const rows = await this.prisma.client.attachment.findMany({ where: { ownerType, ownerId }, orderBy: { createdAt: 'asc' } });
    const gated = this.canOpenGated(p, handler);
    return rows.filter((r) => gated || !GATED_KINDS.includes(r.kind)).map(view);
  }

  async download(id: string, p: Principal, res: Response): Promise<void> {
    const a = await this.prisma.client.attachment.findUnique({ where: { id } });
    if (!a) throw ApiError.notFound('Attachment');
    const handler = await this.readableOwner(p, a.ownerType, a.ownerId);
    if (GATED_KINDS.includes(a.kind) && !this.canOpenGated(p, handler)) {
      throw ApiError.forbidden('Missing permission to open invoices and quotes', { required: [MPerm.ASSETS_COST_READ, MPerm.REPORTS_FINANCE] }).withDenied({
        action: 'attachment.view.invoice',
        entityType: 'attachment',
        entityId: a.id,
      });
    }
    if (!(await this.storage.exists(a.storageKey))) throw ApiError.notFound('Attachment file');
    if (a.kind === 'INVOICE') {
      await this.prisma.runInTx(() =>
        this.audit.record({ action: AuditAction.ATTACHMENT_VIEW_INVOICE, entityType: 'attachment', entityId: a.id, after: { ownerType: a.ownerType, ownerId: a.ownerId, fileName: a.fileName } }),
      );
    }
    const ascii = a.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.status(200);
    res.setHeader('Content-Type', a.mimeType);
    res.setHeader('Content-Length', String(a.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.fileName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    await new Promise<void>((resolve, reject) => {
      const s = this.storage.open(a.storageKey);
      s.on('error', reject);
      res.on('close', resolve);
      s.pipe(res);
    });
  }

  async remove(id: string, reason: string, p: Principal): Promise<void> {
    const a = await this.prisma.client.attachment.findUnique({ where: { id } });
    if (!a) throw ApiError.notFound('Attachment');
    const handler = await this.readableOwner(p, a.ownerType, a.ownerId);
    if (!p.permissions.has(MPerm.ATTACHMENTS_MANAGE) && !(await handler.canWrite(p, a.ownerId))) {
      throw ApiError.forbidden('Missing permission', { required: [MPerm.ATTACHMENTS_MANAGE] });
    }
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const [quotes, returns, disposals, batches] = await Promise.all([
        db.purchaseQuote.count({ where: { attachmentId: id } }),
        db.vendorReturn.count({ where: { debitNoteAttachmentId: id } }),
        db.disposal.count({ where: { certificateAttachmentId: id } }),
        db.importBatch.count({ where: { attachmentId: id } }),
      ]);
      if (quotes + returns + disposals + batches > 0)
        throw new ApiError('IN_USE', 'The attachment is referenced by another record', { quotes, vendorReturns: returns, disposals, importBatches: batches });
      await db.attachment.delete({ where: { id } });
      await this.audit.record({
        action: AuditAction.ATTACHMENT_REMOVE,
        entityType: 'attachment',
        entityId: id,
        before: { ownerType: a.ownerType, ownerId: a.ownerId, kind: a.kind, fileName: a.fileName, size: a.sizeBytes, sha256: a.sha256 },
        reason,
      });
    });
    await this.storage.retire(a.storageKey);
  }
}
