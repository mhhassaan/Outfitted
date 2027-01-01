import { Injectable } from '@nestjs/common';
import type { Prisma, RequestType } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateRequestTypeBody, FormFieldBody, RequestTypeResponse, UpdateRequestTypeBody } from './request-types.dto';

const SNAP = ['code', 'name', 'kind', 'requiresApproval', 'approvalRuleId', 'allowUrgent', 'description', 'formSchema', 'archivedAt'] as const;

/** Management of request types (FR-CFG-022, SCR-68). Archived, never deleted: past requests keep their type. */
@Injectable()
export class RequestTypesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private snap(r: RequestType): Record<string, unknown> {
    return Object.fromEntries(SNAP.map((k) => [k, (r as unknown as Record<string, unknown>)[k] ?? null]));
  }

  private async view(r: RequestType): Promise<RequestTypeResponse> {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      kind: r.kind,
      approvalSubject: r.approvalSubject,
      formSchema: r.formSchema,
      requiresApproval: r.requiresApproval,
      approvalRuleId: r.approvalRuleId,
      allowUrgent: r.allowUrgent,
      description: r.description,
      active: r.archivedAt === null,
      requestCount: await this.db.request.count({ where: { requestTypeId: r.id } }),
    };
  }

  /** A form field list clean enough to render: unique keys, select fields with at least two distinct options. */
  private cleanSchema(fields: FormFieldBody[]): Prisma.InputJsonValue {
    const problems: { field: string; message: string }[] = [];
    const keys = new Set<string>();
    const out = fields.map((f, i) => {
      const field = `formSchema[${i}]`;
      if (keys.has(f.key)) problems.push({ field, message: `the key ${f.key} is used twice` });
      keys.add(f.key);
      const label = f.label.trim();
      if (!label) problems.push({ field, message: 'label is required' });
      if (f.type === 'select') {
        const options = [...new Set((f.options ?? []).map((o) => o.trim()).filter(Boolean))];
        if (options.length < 2) problems.push({ field, message: 'a select field needs at least two different options' });
        return { key: f.key, label, type: f.type, options, required: f.required ?? false };
      }
      if (f.options?.length) problems.push({ field, message: 'only a select field has options' });
      return { key: f.key, label, type: f.type, required: f.required ?? false };
    });
    if (problems.length) throw ApiError.validation(problems);
    return out;
  }

  private async assertRule(approvalRuleId: string | null | undefined): Promise<void> {
    if (!approvalRuleId) return;
    const rule = await this.db.approvalRule.findUnique({ where: { id: approvalRuleId }, select: { subject: true, archivedAt: true } });
    if (!rule || rule.archivedAt) throw ApiError.validation([{ field: 'approvalRuleId', message: 'unknown or archived approval rule' }]);
    if (rule.subject !== 'REQUEST') throw ApiError.validation([{ field: 'approvalRuleId', message: 'the rule is for another approval subject' }]);
  }

  private async assertCodeFree(code: string, selfId?: string): Promise<void> {
    const taken = await this.db.requestType.findFirst({ where: { code: { equals: code, mode: 'insensitive' }, archivedAt: null, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } });
    if (taken) throw ApiError.conflict('A request type with this code already exists', { field: 'code' });
  }

  async create(body: CreateRequestTypeBody): Promise<RequestTypeResponse> {
    const name = body.name.trim();
    if (name.length < 2) throw ApiError.validation([{ field: 'name', message: 'name is required' }]);
    await this.assertCodeFree(body.code);
    await this.assertRule(body.approvalRuleId);
    const formSchema = this.cleanSchema(body.formSchema ?? []);
    const row = await this.prisma.runInTx(async () => {
      const r = await this.db.requestType.create({
        data: {
          code: body.code,
          name,
          kind: body.kind,
          approvalSubject: 'REQUEST',
          formSchema,
          requiresApproval: body.requiresApproval,
          approvalRuleId: body.approvalRuleId ?? null,
          allowUrgent: body.allowUrgent ?? true,
          description: body.description?.trim() || null,
        },
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'request_type', entityId: r.id, after: this.snap(r) });
      return r;
    });
    return this.view(row);
  }

  async update(id: string, body: UpdateRequestTypeBody): Promise<RequestTypeResponse> {
    const cur = await this.db.requestType.findUnique({ where: { id } });
    if (!cur) throw ApiError.notFound('Request type');
    // Purchase, disposal and similar types belong to their own workflows and are not managed here.
    if (cur.approvalSubject !== 'REQUEST') throw ApiError.notFound('Request type');
    const data: Prisma.RequestTypeUpdateInput = {};
    if (body.code !== undefined && body.code !== cur.code) {
      await this.assertCodeFree(body.code, id);
      data.code = body.code;
    }
    if (body.name !== undefined && body.name.trim() !== cur.name) data.name = body.name.trim();
    if (body.kind !== undefined && body.kind !== cur.kind) {
      if ((await this.db.request.count({ where: { requestTypeId: id } })) > 0) {
        throw new ApiError('IN_USE', 'Requests already use this type, so its kind cannot change', { hint: 'Archive the type and create a new one' });
      }
      data.kind = body.kind;
    }
    if (body.formSchema !== undefined) data.formSchema = this.cleanSchema(body.formSchema);
    if (body.requiresApproval !== undefined && body.requiresApproval !== cur.requiresApproval) data.requiresApproval = body.requiresApproval;
    if (body.approvalRuleId !== undefined && body.approvalRuleId !== cur.approvalRuleId) {
      await this.assertRule(body.approvalRuleId);
      data.approvalRule = body.approvalRuleId ? { connect: { id: body.approvalRuleId } } : { disconnect: true };
    }
    if (body.allowUrgent !== undefined && body.allowUrgent !== cur.allowUrgent) data.allowUrgent = body.allowUrgent;
    if (body.description !== undefined && (body.description?.trim() || null) !== cur.description) data.description = body.description?.trim() || null;
    const archive = body.active === false && cur.archivedAt === null;
    const restore = body.active === true && cur.archivedAt !== null;
    if (archive) data.archivedAt = new Date();
    if (restore) {
      await this.assertCodeFree(typeof data.code === 'string' ? data.code : cur.code, id);
      data.archivedAt = null;
    }
    if (Object.keys(data).length === 0) return this.view(cur);
    const row = await this.prisma.runInTx(async () => {
      const r = await this.db.requestType.update({ where: { id }, data });
      await this.audit.record({
        action: archive ? AuditAction.MASTER_ARCHIVE : AuditAction.MASTER_UPDATE,
        entityType: 'request_type',
        entityId: id,
        before: this.snap(cur),
        after: this.snap(r),
        ...(archive ? { reason: 'Request type archived' } : {}),
      });
      return r;
    });
    return this.view(row);
  }
}
