import { Prisma } from '@prisma/client';
import { WorkCalendar } from '../approvals/working-days';
import { dateOnly } from '../assets/asset-view';
import { HELD_LOAN_STATUSES, overdueWorkingDays } from './loan-math';

export const LOAN_INCLUDE = {
  asset: {
    select: {
      id: true,
      tag: true,
      status: true,
      condition: true,
      lossReviewPending: true,
      disposalPending: true,
      pendingDisposalId: true,
      itemModelId: true,
      itemModel: { select: { id: true, name: true, manufacturer: true, category: { select: { id: true, name: true, requiresDataWipe: true } } } },
    },
  },
  borrower: { select: { id: true, name: true, employeeCode: true, managerId: true, status: true } },
  issuedBy: { select: { id: true, name: true } },
  receivedBy: { select: { id: true, name: true } },
  reservation: { select: { id: true, status: true, expiresAt: true } },
} satisfies Prisma.LoanInclude;
export type LoanRow = Prisma.LoanGetPayload<{ include: typeof LOAN_INCLUDE }>;

export type LoanStage = 'RESERVED' | 'ON_LOAN' | 'OVERDUE' | 'LOST_REVIEW' | 'LOST' | 'RETURNED' | 'CANCELLED';

/** The loan as the pool screens show it: the stored status plus what the clock says about it. */
export function toLoanView(l: LoanRow, now: { today: string; cal: WorkCalendar }) {
  const due = dateOnly(l.dueAt);
  const held = (HELD_LOAN_STATUSES as readonly string[]).includes(l.status);
  const pastDue = held && !!due && due < now.today;
  const daysOverdue = held && due ? overdueWorkingDays(due, now.today, now.cal) : l.status === 'LOST' && due ? overdueWorkingDays(due, now.today, now.cal) : 0;
  const lossReviewPending = l.status === 'LOST' && l.asset.lossReviewPending && !l.lostConfirmedAt;
  let stage: LoanStage;
  if (l.status === 'LOST') stage = lossReviewPending ? 'LOST_REVIEW' : 'LOST';
  else if (l.status === 'RESERVED') stage = 'RESERVED';
  else if (l.status === 'RETURNED') stage = 'RETURNED';
  else if (l.status === 'CANCELLED') stage = 'CANCELLED';
  else stage = l.status === 'OVERDUE' || pastDue ? 'OVERDUE' : 'ON_LOAN';
  return {
    id: l.id,
    assetId: l.assetId,
    assetTag: l.asset.tag,
    assetStatus: l.asset.status,
    itemModel: { id: l.asset.itemModel.id, name: l.asset.itemModel.name, manufacturer: l.asset.itemModel.manufacturer },
    category: l.asset.itemModel.category.name,
    requiresDataWipe: l.asset.itemModel.category.requiresDataWipe,
    borrower: { id: l.borrower.id, name: l.borrower.name, employeeCode: l.borrower.employeeCode },
    status: l.status,
    stage,
    loanedAt: l.loanedAt.toISOString(),
    dueAt: due,
    extensionCount: l.extensionCount,
    extendedUntil: dateOnly(l.extendedUntil),
    returnedAt: l.returnedAt?.toISOString() ?? null,
    conditionOut: l.conditionOut,
    conditionIn: l.conditionIn,
    acknowledgedAt: l.acknowledgedAt?.toISOString() ?? null,
    conditionSeen: l.conditionSeen,
    needsAcknowledgement: held && l.status !== 'RESERVED' && !l.acknowledgedAt,
    dataWipeMethod: l.dataWipeMethod,
    wipedAt: l.wipedAt?.toISOString() ?? null,
    overdue: pastDue || l.status === 'OVERDUE' || stage === 'LOST_REVIEW',
    daysOverdue,
    overdueStage: l.overdueStage,
    lossReviewPending,
    disposalPending: l.asset.disposalPending,
    pendingDisposalId: l.asset.pendingDisposalId,
    lostConfirmedAt: l.lostConfirmedAt?.toISOString() ?? null,
    issuedBy: l.issuedBy ? { id: l.issuedBy.id, name: l.issuedBy.name } : null,
    receivedBy: l.receivedBy ? { id: l.receivedBy.id, name: l.receivedBy.name } : null,
    reservationId: l.reservationId,
    holdExpiresAt: l.status === 'RESERVED' ? (l.reservation?.expiresAt?.toISOString() ?? null) : null,
    requestId: l.requestId,
    note: l.note,
  };
}
export type LoanView = ReturnType<typeof toLoanView>;
