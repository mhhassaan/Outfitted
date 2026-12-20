import { Prisma } from '@prisma/client';
import { dateOnly } from '../assets/asset-view';
import { money } from '../assets/depreciation';
import { autoCloseDay, reopenUntil, ticketNumber, warrantyActive, TicketStatusName } from './ticket-math';

export const TICKET_INCLUDE = {
  asset: {
    select: {
      id: true,
      tag: true,
      status: true,
      warrantyEnd: true,
      currentHolderId: true,
      disposalPending: true,
      pendingDisposalId: true,
      currentHolder: { select: { id: true, name: true } },
      itemModel: { select: { name: true, categoryId: true, category: { select: { name: true } } } },
    },
  },
  repairLoan: { select: { id: true, borrower: { select: { id: true, name: true } } } },
  reportedBy: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
  loanerAsset: { select: { id: true, tag: true, itemModel: { select: { name: true } } } },
  schedule: { select: { id: true, title: true } },
} satisfies Prisma.MaintenanceTicketInclude;

export type TicketRow = Prisma.MaintenanceTicketGetPayload<{ include: typeof TICKET_INCLUDE }>;

export interface TicketViewOptions {
  cost: boolean;
  today: string;
  autoCloseDays: number;
  reopenDays: number;
}

/** List and detail core. Costs are null and `costMasked` true without cost rights (FR-AST-011). */
export function toTicketView(t: TicketRow, o: TicketViewOptions) {
  const total = new Prisma.Decimal(t.partsCost).plus(t.labourCost);
  const status = t.status as TicketStatusName;
  const warrantyEnd = dateOnly(t.asset.warrantyEnd);
  return {
    id: t.id,
    number: t.number,
    displayNumber: ticketNumber(t.number),
    type: t.type,
    status: t.status,
    priority: t.priority,
    title: t.title,
    issue: t.issue,
    asset: {
      id: t.asset.id,
      tag: t.asset.tag,
      status: t.asset.status,
      model: t.asset.itemModel.name,
      category: t.asset.itemModel.category.name,
      holder: t.asset.currentHolder,
      disposalPending: t.asset.disposalPending,
      pendingDisposalId: t.asset.pendingDisposalId,
    },
    warrantyEnd,
    warrantyActive: warrantyActive(warrantyEnd, o.today),
    reportedBy: t.reportedBy,
    repairLoan: t.repairLoan,
    loanerRecipient: t.repairLoan?.borrower ?? t.asset.currentHolder,
    loanerOffered: !!t.repairLoan,
    assignee: t.assignee,
    vendor: t.vendor,
    warrantyClaim: t.warrantyClaim,
    warrantyClaimRef: t.warrantyClaimRef,
    diagnosis: t.diagnosis,
    resolution: t.resolution,
    downtimeHours: t.downtimeHours === null ? null : money(t.downtimeHours),
    currency: t.currency,
    costMasked: !o.cost,
    partsCost: o.cost ? money(t.partsCost) : null,
    labourCost: o.cost ? money(t.labourCost) : null,
    totalCost: o.cost ? money(total) : null,
    loaner: t.loanerAsset ? { assetId: t.loanerAsset.id, tag: t.loanerAsset.tag, model: t.loanerAsset.itemModel.name } : null,
    recommendRetire: t.recommendRetire,
    retireDeclinedAt: t.retireDeclinedAt?.toISOString() ?? null,
    retireDeclinedReason: t.retireDeclinedReason,
    cancelReason: t.cancelReason,
    schedule: t.schedule,
    requestId: t.requestId,
    openedAt: t.openedAt.toISOString(),
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
    closedAt: t.closedAt?.toISOString() ?? null,
    updatedAt: t.updatedAt.toISOString(),
    autoCloseOn: status === 'RESOLVED' && !t.recommendRetire && t.resolvedAt ? autoCloseDay(t.resolvedAt, o.autoCloseDays) : null,
    reopenUntil: reopenUntil({ status, resolvedAt: t.resolvedAt, closedAt: t.closedAt }, o.reopenDays),
  };
}

export type TicketView = ReturnType<typeof toTicketView>;
