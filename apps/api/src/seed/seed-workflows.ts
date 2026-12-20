import { Injectable } from '@nestjs/common';
import type { ApprovalSubject } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import type { Principal } from '../common/permissions';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SeedWorkflows {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ctx: RequestContext,
    private readonly access: PermissionCacheService,
    private readonly approvals: ApprovalEngine,
  ) {}

  async principal(userId: string): Promise<Principal> {
    const entry = await this.access.get(userId);
    if (!entry) throw new Error(`Seed workflow user ${userId} is missing`);
    return {
      userId,
      name: entry.name,
      sessionId: null,
      roleCodes: entry.roles.map(({ code }) => code),
      permissions: new Set(entry.permissions.keys()),
      scopes: entry.permissions,
    };
  }

  async as<T>(principal: Principal, action: () => Promise<T>): Promise<T> {
    const previous = this.ctx.actor;
    this.ctx.setActor({ type: 'USER', id: principal.userId, name: principal.name });
    try {
      return await action();
    } finally {
      if (previous) this.ctx.setActor(previous);
    }
  }

  pending(subjectType: ApprovalSubject, subjectId: string) {
    return this.prisma.client.approval.findMany({
      where: { subjectType, subjectId, status: 'PENDING' },
      orderBy: { stepOrder: 'asc' },
      select: { id: true, approverId: true },
    });
  }

  async decide(step: { id: string; approverId: string }, decision: 'APPROVE' | 'REJECT', comment?: string) {
    const principal = await this.principal(step.approverId);
    return this.as(principal, () => this.approvals.decide(step.id, decision, { comment }, principal));
  }

  async approve(steps: { id: string; approverId: string }[]): Promise<void> {
    if (steps.length === 0) return;
    const principals = await Promise.all(steps.map(({ approverId }) => this.principal(approverId)));
    await this.prisma.runInTx(async () => {
      for (const [index, { id }] of steps.entries()) {
        const principal = principals[index];
        await this.as(principal, () => this.approvals.decide(id, 'APPROVE', {}, principal));
      }
    });
  }
}

export async function demoPdf(title: string, name: string, body: string): Promise<Express.Multer.File> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: title } });
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(20).text(title).moveDown().fontSize(12).text(body);
    doc.moveDown().text('Synthetic sample for the Outfitted demo.');
    doc.end();
  });
  return {
    fieldname: 'file',
    originalname: name,
    mimetype: 'application/pdf',
    encoding: '7bit',
    size: buffer.length,
    buffer,
  } as Express.Multer.File;
}
