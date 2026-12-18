import type { Prisma } from '@prisma/client';

export const APPROVAL_INCLUDE = {
  approver: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
  delegation: { select: { id: true, delegator: { select: { id: true, name: true } }, delegate: { select: { id: true, name: true } } } },
} satisfies Prisma.ApprovalInclude;

export type ApprovalRow = Prisma.ApprovalGetPayload<{ include: typeof APPROVAL_INCLUDE }>;

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** One step of a saved chain as the API returns it (FR-REQ-030). */
export function toApprovalView(a: ApprovalRow) {
  return {
    id: a.id,
    subjectType: a.subjectType,
    subjectId: a.subjectId,
    stepOrder: a.stepOrder,
    attempt: a.attempt,
    status: a.status,
    approverType: a.approverType,
    approver: { id: a.approver.id, name: a.approver.name },
    decidedBy: a.decidedBy ? { id: a.decidedBy.id, name: a.decidedBy.name } : null,
    delegation: a.delegation ? { id: a.delegation.id, delegator: a.delegation.delegator, delegate: a.delegation.delegate } : null,
    comment: a.comment,
    skipReason: a.skipReason,
    escalatedFromId: a.escalatedFromId,
    amountSnapshot: a.amountSnapshot?.toFixed(2) ?? null,
    activatedAt: iso(a.activatedAt),
    remindedAt: iso(a.remindedAt),
    escalatedAt: iso(a.escalatedAt),
    decidedAt: iso(a.decidedAt),
    isExecutiveDecision: a.isExecutiveDecision,
    isOverride: a.isOverride,
    overriddenById: a.overriddenById,
    overrideApprovalId: a.overrideApprovalId,
    overrideReason: a.overrideReason,
    createdAt: a.createdAt.toISOString(),
  };
}
export type ApprovalView = ReturnType<typeof toApprovalView>;
