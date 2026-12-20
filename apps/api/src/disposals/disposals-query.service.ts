import { Injectable } from '@nestjs/common';
import { DisposalMethod, DisposalStatus, Prisma } from '@prisma/client';
import { APPROVAL_INCLUDE, toApprovalView } from '../approvals/approval-view';
import { ApprovalQueries } from '../approvals/approval-queries.service';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { canReadCost } from '../assets/asset-permissions';
import { money } from '../assets/depreciation';
import { scopeFor, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { parseFilters, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';

export const DisposalPerm = { READ: 'disposals.read', PROPOSE: 'disposals.propose', APPROVE: 'disposals.approve' } as const;
export const disposalSubject = (method: DisposalMethod) => (method === 'WRITE_OFF' ? 'WRITE_OFF' : 'DISPOSAL');

const user = { select: { id: true, name: true } } as const;
const INCLUDE = {
  asset: {
    select: {
      id: true,
      tag: true,
      status: true,
      disposalPending: true,
      pendingDisposalId: true,
      itemModel: {
        select: { id: true, name: true, manufacturer: true, category: { select: { id: true, name: true, requiresDataWipe: true } } },
      },
    },
  },
  proposedBy: user,
  approvedBy: user,
  wipeDoneBy: user,
  certificateAttachment: { select: { id: true, fileName: true, kind: true } },
} satisfies Prisma.DisposalInclude;

function view(row: Prisma.DisposalGetPayload<{ include: typeof INCLUDE }>, principal: Principal) {
  const { asset, createdAt, updatedAt, approvedAt, completedAt, wipeDoneAt, proceeds, bookValueAtDisposal, ...fields } = row;
  const cost = canReadCost(principal.permissions);
  return {
    ...fields,
    asset: { ...asset, displayName: asset.itemModel.name, requiresDataWipe: asset.itemModel.category.requiresDataWipe },
    assetTag: asset.tag,
    proposedAt: createdAt,
    createdAt,
    updatedAt,
    approvedAt,
    completedAt,
    wipeDoneAt,
    proceeds: cost ? money(proceeds) : null,
    bookValueAtDisposal: cost ? money(bookValueAtDisposal) : null,
    gainOrLoss: cost && bookValueAtDisposal ? money(proceeds.minus(bookValueAtDisposal)) : null,
    costMasked: !cost,
    subjectType: disposalSubject(row.method),
  };
}

const FILTERS = ['status', 'method', 'assetId', 'from', 'to'] as const;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function filterEnum<T extends string>(name: string, input: string[] | undefined, values: readonly T[]): T[] | undefined {
  if (input?.some((v) => !(values as readonly string[]).includes(v))) throw new ApiError('INVALID_FILTER', `Unknown ${name}`, { field: `filter[${name}]`, allowed: values });
  return input as T[] | undefined;
}

function dateFilter(name: string, input: string[] | undefined): Date | undefined {
  if (!input?.length) return undefined;
  const date = new Date(`${input[0]}T00:00:00.000Z`);
  if (input.length !== 1 || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input[0]) {
    throw new ApiError('INVALID_FILTER', `${name} must be a date (YYYY-MM-DD)`, { field: `filter[${name}]` });
  }
  return date;
}

@Injectable()
export class DisposalsQuery {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalQueries,
    private readonly life: AssetLifecycle,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private scope(principal: Principal): Prisma.DisposalWhereInput | null {
    const scope = scopeFor(principal, DisposalPerm.READ);
    return scope ? (scopeWhere(scope, principal.userId, { ownerIdField: 'proposedById', ownerRelation: 'proposedBy' }) as Prisma.DisposalWhereInput) : null;
  }

  async readable(id: string, principal: Principal) {
    const row = await this.db.disposal.findUnique({ where: { id }, include: INCLUDE });
    if (!row) throw ApiError.notFound('Disposal');
    if (row.proposedById === principal.userId || row.lossHolderId === principal.userId) return row;
    const scope = this.scope(principal);
    if (scope && (await this.db.disposal.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true } }))) return row;
    if (await this.approvals.isApproverOf(disposalSubject(row.method), id, principal.userId)) return row;
    throw ApiError.notFound('Disposal');
  }

  async get(id: string, principal: Principal) {
    const row = await this.readable(id, principal);
    return this.detail(row, principal);
  }

  async forMutation(id: string, principal: Principal) {
    const row = await this.db.disposal.findUnique({ where: { id }, include: INCLUDE });
    if (!row) throw ApiError.notFound('Disposal');
    return this.detail(row, principal);
  }

  private async detail(row: Prisma.DisposalGetPayload<{ include: typeof INCLUDE }>, principal: Principal) {
    const approvals = await this.db.approval.findMany({
      where: { subjectType: disposalSubject(row.method), subjectId: row.id },
      include: APPROVAL_INCLUDE,
      orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }],
    });
    const currentStep = approvals.find((step) => step.status === 'PENDING' || step.status === 'ESCALATED')?.stepOrder ?? null;
    let canManage = false;
    if (principal.permissions.has(DisposalPerm.PROPOSE)) {
      try {
        await this.life.assertCategoryAllowed(principal, await this.life.load(row.assetId));
        canManage = true;
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'FORBIDDEN') throw error;
      }
    }
    return {
      ...view(row, principal),
      canManage,
      currentStep,
      approvals: approvals.map((step) => ({ ...toApprovalView(step), amountSnapshot: canReadCost(principal.permissions) ? (step.amountSnapshot?.toFixed(2) ?? null) : null })),
    };
  }

  async list(raw: Record<string, unknown>, principal: Principal) {
    const scope = this.scope(principal);
    if (!scope) throw ApiError.forbidden('Missing permission', { required: [DisposalPerm.READ] });
    const filters = parseFilters({ ...raw, ...Object.fromEntries(FILTERS.filter((key) => raw[key] !== undefined).map((key) => [`filter[${key}]`, raw[key]])) }, FILTERS);
    const page = parsePagination({ page: raw.page, pageSize: raw.pageSize ?? raw.limit });
    const from = dateFilter('from', filters.from);
    const to = dateFilter('to', filters.to);
    if (from && to && from > to) throw new ApiError('INVALID_FILTER', 'from must be on or before to', { field: 'filter[from]' });
    if (to) to.setUTCDate(to.getUTCDate() + 1);
    if (filters.assetId?.some((id) => !idPattern.test(id))) throw new ApiError('INVALID_FILTER', 'assetId must be an id', { field: 'filter[assetId]' });
    const status = filterEnum('status', filters.status, Object.values(DisposalStatus));
    const method = filterEnum('method', filters.method, Object.values(DisposalMethod));
    const where: Prisma.DisposalWhereInput = {
      AND: [
        scope,
        ...(status ? [{ status: { in: status } }] : []),
        ...(method ? [{ method: { in: method } }] : []),
        ...(filters.assetId ? [{ assetId: { in: filters.assetId } }] : []),
        ...(from || to ? [{ createdAt: { gte: from, lt: to } }] : []),
        ...(typeof raw.q === 'string' && raw.q.trim()
          ? [{ asset: { OR: [{ tag: { contains: raw.q.trim(), mode: 'insensitive' as const } }, { itemModel: { name: { contains: raw.q.trim(), mode: 'insensitive' as const } } }] } }]
          : []),
      ],
    };
    const [rows, total, financials] = await Promise.all([
      this.db.disposal.findMany({ where, include: INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: page.skip, take: page.take }),
      this.db.disposal.count({ where }),
      canReadCost(principal.permissions) ? this.db.disposal.aggregate({ where: { AND: [where, { status: 'COMPLETED' }] }, _sum: { proceeds: true, bookValueAtDisposal: true } }) : null,
    ]);
    const totals = financials
      ? {
          proceeds: money(financials._sum.proceeds ?? 0),
          gainOrLoss: money(new Prisma.Decimal(financials._sum.proceeds ?? 0).minus(financials._sum.bookValueAtDisposal ?? 0)),
        }
      : null;
    return {
      ...toPage(
        rows.map((row) => view(row, principal)),
        total,
        page,
      ),
      totals,
    };
  }
}
