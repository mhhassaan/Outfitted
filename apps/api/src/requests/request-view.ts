import type { Prisma } from '@prisma/client';
import type { ApprovalView } from '../approvals/approval-view';

const person = { select: { id: true, name: true } } as const;

export const REQUEST_LIST_INCLUDE = {
  requester: person,
  beneficiary: person,
  createdBy: person,
  requestType: { select: { id: true, code: true, name: true, kind: true } },
  requestLinesByRequest: {
    orderBy: { createdAt: 'asc' },
    select: { id: true, quantity: true, fulfilledQuantity: true, itemModel: { select: { name: true } }, softwareLicense: { select: { name: true } }, asset: { select: { tag: true } } },
  },
} satisfies Prisma.RequestInclude;

export const REQUEST_DETAIL_INCLUDE = {
  requester: person,
  beneficiary: person,
  createdBy: person,
  cancelledBy: person,
  completedBy: person,
  toLocation: { select: { id: true, name: true } },
  overriddenBy: person,
  requestType: { select: { id: true, code: true, name: true, kind: true, requiresApproval: true, allowUrgent: true, formSchema: true } },
  requestLinesByRequest: {
    orderBy: { createdAt: 'asc' },
    include: {
      itemModel: { select: { id: true, name: true, manufacturer: true, isSerialised: true, categoryId: true, category: { select: { name: true, kind: true } } } },
      softwareLicense: { select: { id: true, name: true } },
      asset: { select: { id: true, tag: true, itemModel: { select: { categoryId: true, category: { select: { name: true } } } } } },
    },
  },
  commentsByRequest: { orderBy: { createdAt: 'asc' }, include: { author: person } },
  assignmentsByRequest: { select: { id: true, assetId: true, userId: true, assignedAt: true, returnedAt: true, asset: { select: { tag: true } } } },
  licenseSeatsByRequest: { select: { id: true, licenseId: true, userId: true, assignedAt: true, revokedAt: true } },
  stockMovementsByRequest: { select: { id: true, itemModelId: true, type: true, quantity: true, occurredAt: true } },
  loansByRequest: { select: { id: true, assetId: true, status: true } },
  purchaseRequestsByRequest: { select: { id: true, number: true, status: true } },
} satisfies Prisma.RequestInclude;

export type RequestListRow = Prisma.RequestGetPayload<{ include: typeof REQUEST_LIST_INCLUDE }>;
export type RequestDetailRow = Prisma.RequestGetPayload<{ include: typeof REQUEST_DETAIL_INCLUDE }>;

const iso = (d: Date | null) => d?.toISOString() ?? null;
const money = (d: Prisma.Decimal | { toFixed(n: number): string }) => d.toFixed(2);
const qty = (d: Prisma.Decimal) => Number(d);

type LineLike = { quantity: Prisma.Decimal; itemModel?: { name: string } | null; softwareLicense?: { name: string } | null; asset?: { tag: string } | null };

/** "2 x Dell U2723, Claude Code seat" for lists, notifications and the inbox. */
export function summaryOf(lines: LineLike[]): string {
  const parts = lines.map((l) => {
    const name = l.itemModel?.name ?? l.softwareLicense?.name ?? l.asset?.tag ?? 'item';
    return Number(l.quantity) > 1 ? `${Number(l.quantity)} x ${name}` : name;
  });
  const shown = parts.slice(0, 3).join(', ');
  return parts.length > 3 ? `${shown} and ${parts.length - 3} more` : shown;
}

export function toRequestListView(r: RequestListRow) {
  return {
    id: r.id,
    number: r.number,
    kind: r.kind,
    status: r.status,
    urgent: r.urgent,
    requestType: r.requestType,
    requester: r.requester,
    beneficiary: r.beneficiary,
    createdBy: r.createdBy,
    reason: r.reason,
    summary: summaryOf(r.requestLinesByRequest),
    lineCount: r.requestLinesByRequest.length,
    estimatedValue: money(r.estimatedValue),
    currency: r.currency,
    currentStep: r.currentStep,
    fulfilledBeforeApproval: r.fulfilledBeforeApproval,
    overridden: r.overriddenAt !== null,
    employeeEventId: r.employeeEventId,
    submittedAt: iso(r.submittedAt),
    decidedAt: iso(r.decidedAt),
    completedAt: iso(r.completedAt),
    cancelledAt: iso(r.cancelledAt),
    createdAt: r.createdAt.toISOString(),
    version: r.version,
  };
}

export interface TimelineEvent {
  at: string;
  type: string;
  actor: string | null;
  text: string;
}

export function toRequestDetailView(r: RequestDetailRow, approvals: ApprovalView[]) {
  const lines = r.requestLinesByRequest.map((l) => ({
    id: l.id,
    itemModel: l.itemModel,
    softwareLicense: l.softwareLicense,
    asset: l.asset,
    quantity: qty(l.quantity),
    fulfilledQuantity: qty(l.fulfilledQuantity),
    estimatedUnitCost: money(l.estimatedUnitCost),
    estimatedValue: (Number(l.estimatedUnitCost) * qty(l.quantity)).toFixed(2),
    returnStatus: l.returnStatus,
    note: l.note,
    /** An asset is held for this line (FR-REQ-028): it names an asset and the line is not fulfilled yet. */
    reserved: l.assetId !== null && l.cancelledAt === null && qty(l.fulfilledQuantity) < qty(l.quantity),
    cancelled: l.cancelledAt !== null,
    cancelNote: l.cancelNote,
    cancelledAt: iso(l.cancelledAt),
  }));
  const timeline: TimelineEvent[] = [
    { at: r.createdAt.toISOString(), type: 'CREATED', actor: r.createdBy.name, text: `Request ${r.number} created${r.createdById !== r.requesterId ? ` for ${r.requester.name}` : ''}` },
  ];
  if (r.submittedAt) timeline.push({ at: r.submittedAt.toISOString(), type: 'SUBMITTED', actor: r.requester.name, text: 'Submitted' });
  for (const a of approvals) {
    const who = a.decidedBy?.name ?? a.approver.name;
    if (a.isOverride) timeline.push({ at: a.decidedAt ?? a.createdAt, type: 'OVERRIDE', actor: who, text: `Executive override by ${who}${a.overrideReason ? `: ${a.overrideReason}` : ''}` });
    else if (a.status === 'APPROVED' || a.status === 'REJECTED') {
      const via = a.isExecutiveDecision ? ' (executive decision)' : a.delegation ? ` (delegate of ${a.delegation.delegator.name})` : '';
      timeline.push({ at: a.decidedAt ?? a.createdAt, type: a.status, actor: who, text: `Step ${a.stepOrder} ${a.status.toLowerCase()} by ${who}${via}${a.comment ? `: ${a.comment}` : ''}` });
    } else if (a.status === 'SKIPPED' && a.skipReason)
      timeline.push({ at: a.createdAt, type: 'SKIPPED', actor: null, text: `Step ${a.stepOrder} skipped (${a.skipReason.toLowerCase().replace('_', ' ')})` });
    else if (a.status === 'SKIPPED_BY_OVERRIDE')
      timeline.push({ at: r.overriddenAt?.toISOString() ?? a.createdAt, type: 'SKIPPED_BY_OVERRIDE', actor: null, text: `Step ${a.stepOrder} skipped by executive override (${a.approver.name})` });
    if (a.escalatedAt) timeline.push({ at: a.escalatedAt, type: 'ESCALATED', actor: null, text: `Step ${a.stepOrder} escalated from ${a.approver.name}` });
    if (a.comment && a.comment.startsWith('Fallback')) timeline.push({ at: a.createdAt, type: 'FALLBACK', actor: null, text: `Step ${a.stepOrder}: fallback approver ${a.approver.name}` });
  }
  if (r.completedAt)
    timeline.push({ at: r.completedAt.toISOString(), type: 'COMPLETED', actor: r.completedBy?.name ?? null, text: r.completedBy ? `Completed by ${r.completedBy.name}` : 'Completed' });
  if (r.cancelledAt) timeline.push({ at: r.cancelledAt.toISOString(), type: 'CANCELLED', actor: r.cancelledBy?.name ?? null, text: `Cancelled${r.cancelReason ? `: ${r.cancelReason}` : ''}` });
  for (const c of r.commentsByRequest) timeline.push({ at: c.createdAt.toISOString(), type: 'COMMENT', actor: c.author.name, text: c.body });
  timeline.sort((a, b) => a.at.localeCompare(b.at));

  return {
    ...toRequestListView({ ...r, requestLinesByRequest: r.requestLinesByRequest }),
    requestType: r.requestType,
    urgentReason: r.urgentReason,
    formData: r.formData,
    assetId: r.assetId,
    rejectionReason: r.rejectionReason,
    cancelReason: r.cancelReason,
    cancelledBy: r.cancelledBy,
    completedBy: r.completedBy,
    toLocation: r.toLocation,
    overriddenById: r.overriddenById,
    overriddenBy: r.overriddenBy,
    overrideReason: r.overrideReason,
    overriddenAt: iso(r.overriddenAt),
    lines,
    approvals,
    comments: r.commentsByRequest.map((c) => ({ id: c.id, author: c.author, body: c.body, createdAt: c.createdAt.toISOString() })),
    links: {
      assignments: r.assignmentsByRequest.map((a) => ({
        id: a.id,
        assetId: a.assetId,
        assetTag: a.asset.tag,
        userId: a.userId,
        assignedAt: a.assignedAt.toISOString(),
        returnedAt: iso(a.returnedAt),
      })),
      licenseSeats: r.licenseSeatsByRequest.map((s) => ({ id: s.id, licenseId: s.licenseId, userId: s.userId, assignedAt: s.assignedAt.toISOString(), revokedAt: iso(s.revokedAt) })),
      stockMovements: r.stockMovementsByRequest.map((m) => ({ id: m.id, itemModelId: m.itemModelId, type: m.type, quantity: qty(m.quantity), occurredAt: m.occurredAt.toISOString() })),
      loans: r.loansByRequest,
      purchaseRequests: r.purchaseRequestsByRequest,
    },
    timeline,
  };
}
export type RequestDetailView = ReturnType<typeof toRequestDetailView>;
